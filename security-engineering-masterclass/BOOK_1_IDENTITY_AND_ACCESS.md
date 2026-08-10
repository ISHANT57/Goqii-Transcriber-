# Security Engineering Masterclass
## Book 1 — Identity & Access: OAuth Mechanics, Step-Up Re-Auth, Cloud IAM

**Cross-reference:** JWT structure and OAuth2 theory are in `BACKEND_FUNDAMENTALS.md` §4.4.
This repo's real JWKS-based local verification is in `supabase-engineering-masterclass` Book
1. RLS and the service-role bypass are in `RESUME_DEFENSE_PACK.md` claim 4. **None of that is
repeated here.** This book covers OAuth's actual authorization-code flow mechanics (never
detailed elsewhere), this repo's real step-up re-authentication endpoint (quoted for the first
time in this documentation set), and cloud IAM.

---

## Production Story
A clinical note is finalized and signed off. Six months later, a legal dispute asks: *can you
prove the specific doctor, at that specific moment, was the one who actually signed this?* A
valid session cookie from an hour earlier isn't proof of that — sessions can be left open on
a shared clinic computer, a browser tab can persist across a doctor stepping away. **This
repo's real answer is step-up re-authentication** — requiring a *fresh* proof of identity at
the exact moment of the highest-stakes action, not just trusting whatever session happened to
be active. Part II is built entirely around the real code that does this.

---

# Part I — OAuth: The Authorization Code Flow, Mechanically

## Why "OAuth" as commonly used means one specific flow
`BACKEND_FUNDAMENTALS.md` covers OAuth2 at the theory level. In practice, "login with Google/
GitHub" almost always means the **Authorization Code flow**, specifically — the actual
step-by-step mechanics, never walked through elsewhere in this documentation set:

```
1. Your app redirects the user to the provider (Google): 
     GET https://accounts.google.com/o/oauth2/auth?client_id=...&redirect_uri=...&scope=...
2. User authenticates AT GOOGLE, not on your site — your app never sees their Google password
3. Google redirects back to YOUR redirect_uri with a short-lived, single-use `code`
4. Your BACKEND (never the browser) exchanges that code for tokens:
     POST https://oauth2.googleapis.com/token
     { client_id, client_secret, code, redirect_uri }
5. Google returns an access token (and often a refresh token) — NOW your app has proof of identity
```

**Why step 4 must happen server-side, never in the browser:** it requires `client_secret` — a
value that must never reach client-side JavaScript, since anything shipped to a browser is
extractable (`frontend-engineering-masterclass` Book 3's `NEXT_PUBLIC_`/`VITE_` danger,
restated for OAuth secrets specifically). The authorization *code* from step 3 is safe to pass
through the browser precisely because it's useless without the secret to redeem it.

## PKCE — the fix for OAuth on clients that can't hold a secret
A mobile app or a single-page app has **no safe place to store `client_secret`** — it's
compiled into the client, extractable by anyone. **PKCE (Proof Key for Code Exchange)**
replaces the secret with a per-request, dynamically generated proof: the client creates a
random `code_verifier`, sends its hash (`code_challenge`) in step 1, and presents the original
`code_verifier` in step 4 — the authorization server checks the hash matches, proving the same
client that started the flow is the one completing it, **without any long-lived secret ever
existing on the client at all**.

## Common mistakes
- **Exchanging the authorization code from client-side JavaScript** — exposes `client_secret`
  to extraction, defeating the entire security model of the flow.
- **Skipping PKCE on a mobile/SPA client** that has no legitimate way to protect a client
  secret — without it, a malicious app on the same device could intercept the authorization
  code via a shared redirect URI scheme and complete the exchange itself.
- **Confusing the authorization code with the access token** — the code is single-use,
  short-lived, and worthless without the secret/PKCE proof; the access token is the actual
  credential, and conflating the two in a security discussion is a real, common confusion
  worth avoiding precisely in an interview setting.

## Mental model
**The authorization code is a claim ticket, not the actual coat. Handing someone your claim
ticket doesn't give them your coat — only the counter (the server, holding the secret or the
PKCE proof) can redeem it for the real thing.**

## Cheat sheet
```
Authorization Code flow: redirect to provider → user authenticates THERE → code returned →
  SERVER exchanges code + client_secret for tokens (never in the browser)
PKCE → replaces client_secret with a per-request hash/verifier pair, for clients that can't hold a secret
Authorization code ≠ access token — the code is a single-use claim ticket, not the credential itself
```

## Exercise
Diagram the authorization-code flow specifically for a scenario where the OAuth client is this
repo's own Next.js app (which has a real backend, per `apps/api`) versus a hypothetical
Expo-based version of the mobile shell (`mobile/`, which cannot safely hold a secret) — where
does PKCE become necessary in the second case but not strictly the first?

---

# Part II — Step-Up Re-Authentication: This Repo's Real Implementation

## Real production example — quoted in full for the first time in this documentation set
```ts
// apps/api/src/routes/sessions.ts — POST /sessions/:id/signoff
// IT Act 2000 §5: a finalised clinical record must be attributable. Require
// a fresh step-up re-authentication proof before accepting the signature.
await verifyReauth(body.reauth_access_token, req.doctorId!);

const signoffMethod: SignoffMethod =
  body.reauth_method === "otp" ? "otp"
  : body.reauth_method === "oauth" ? "oauth"
  : "password";
```

## Why this is genuinely different from checking the existing session
**A normal authenticated request checks "is there a valid session right now."** Step-up
re-auth checks something stronger: "did this specific person prove their identity **again**,
**freshly**, **for this specific action**." The distinction matters legally and practically —
an active session proves *a* browser tab is authenticated; a fresh re-auth proves *the person*
is actually present and deliberately confirming, at the moment of the highest-stakes action
this system performs (a legally attributable clinical signature).

## Three real proof methods, and why the type is worth having
`SignoffMethod` being `"otp" | "oauth" | "password"` — not a boolean "reauthenticated: true" —
means the system records **which specific method** proved identity for this signature, not
just that *some* re-proof happened. This matters for the same attributability reason the
whole feature exists: an audit trail that says "re-authenticated via OTP sent to the doctor's
registered phone" is meaningfully stronger evidence than a bare "re-authenticated: true" flag
would be, if this record's authenticity is ever legally challenged.

## The verification itself — a second, independent token check
`verifyReauth(body.reauth_access_token, req.doctorId!)` takes a **separate** access token
(freshly issued by the re-auth step, distinct from the request's own primary auth header) and
confirms it belongs to the *same* doctor (`req.doctorId`) already established by the request's
normal auth middleware. **This double-check is the actual security property:** it's not
enough that *a* valid re-auth token exists — it must belong to the *same identity* already
authenticated on this request, preventing a scenario where a stale or mismatched re-auth token
from a different session gets accepted.

## Common mistakes
- **Treating "the user is logged in" as sufficient for a legally/financially high-stakes
  action** — exactly the gap step-up auth exists to close; a valid session and a deliberate,
  fresh confirmation are different security guarantees.
- **Recording re-authentication as a boolean instead of the specific method used** — loses
  audit-trail strength for exactly the kind of dispute this feature exists to defend against.
- **Not verifying the re-auth token belongs to the SAME identity** as the request's primary
  auth — checking "is this a valid re-auth token" without also checking "is it valid *for this
  specific doctor*" leaves a real cross-identity gap.

## Mental model
**A normal session is like a hotel key card that stays active for your whole stay. Step-up
re-authentication is the hotel asking for your ID again specifically before letting you into
the safe — being in the building isn't enough proof for that specific, higher-stakes door.**

## Cheat sheet
```
Session check → "is there a valid session right now" — necessary but not sufficient for high-stakes actions
Step-up re-auth → fresh, deliberate re-proof of identity, FOR this specific action, at this moment
Record the SPECIFIC method (OTP/OAuth/password), not just a boolean — stronger audit evidence
Verify the re-auth token belongs to the SAME identity as the request's primary auth — not just "any valid token"
```

## Exercises
1. Read `apps/api/src/routes/sessions.ts`'s full `/signoff` handler. Identify every field
   merged into the final note update, and explain why step-up auth is required before any of
   them are persisted, not just for the signature itself.
2. Design a step-up re-authentication requirement for a hypothetical "permanently delete
   patient record" endpoint in this repo — which of the three real proof methods (`otp`/
   `oauth`/`password`) would you require, and would you require more than one?

---

# Part III — Cloud Security & IAM 🌐

## The core principle underneath every cloud provider's security model
**Least privilege, enforced structurally, not just by convention** — every identity (a human,
a service, an API key) should hold the *minimum* set of permissions its actual job requires,
scoped as narrowly as the provider's IAM system allows. This is the exact same principle from
`OOD_LLD_MASTERY.md`'s Interface Segregation and `genai-engineering-masterclass`'s
privilege-separation-for-agents discussion — restated once more, now at the cloud-identity
layer, because it's the same idea recurring at every layer of this entire documentation set.

## The shared responsibility model
Every major cloud provider draws an explicit line: the provider secures the infrastructure
**up to** a point (physical security, hypervisor isolation, the managed service's own
platform); everything **above** that line — your IAM policies, your application code, your
data — is your responsibility. **The real, common mistake this causes:** assuming "it's on
AWS/Render/Vercel, so it's secure" — a managed platform secures its own layer; a misconfigured
IAM policy or an exposed API key is squarely the customer's failure, not the provider's,
regardless of how secure the underlying infrastructure is.

## This repo's own real, inferable IAM posture
`GOOGLE_APPLICATION_CREDENTIALS` (real, in `.env.example`) points to a **service-account JSON
file** — Google Cloud's IAM mechanism for a non-human identity (this repo's own backend)
authenticating to Google APIs (Gemini) with a specific, scoped role, rather than a shared,
broad API key. **This is the cloud-IAM version of exactly this book's least-privilege
principle** — a service account's role can be scoped to only the specific Google Cloud APIs
this app actually calls, rather than granting broad account-level access.

## Common mistakes
- **Using a broad, account-level API key** where a scoped service-account role would work —
  loses the least-privilege boundary entirely; a leaked broad key exposes far more than a
  leaked narrowly-scoped one would.
- **Assuming a managed platform's security absorbs your own IAM misconfigurations** — the
  shared responsibility model's real, common failure mode; the platform being secure doesn't
  make an overly-permissive role you configured on top of it secure.
- **Never rotating or auditing service-account credentials** — a real, common gap; a
  service-account JSON file, once created, often just sits unrotated indefinitely unless a
  deliberate process exists to review and rotate it (Book 3's secrets-management chapter).

## Mental model
**The cloud provider secures the building. You still have to lock your own office door and
decide who gets a key to which room** — the shared responsibility model, restated as the
thing it actually means for a working engineer, not just a compliance diagram.

## Cheat sheet
```
Least privilege → every identity gets the MINIMUM permissions its actual job needs, structurally enforced
Shared responsibility → provider secures infrastructure UP TO a point; your IAM/code/data is YOUR job past that
Service account (this repo's GOOGLE_APPLICATION_CREDENTIALS) → a scoped, non-human identity — least privilege in practice
```

## Exercise
For this repo's real `GOOGLE_APPLICATION_CREDENTIALS` service account, design the minimum IAM
role scope it should actually hold — which specific Google Cloud APIs does this app's Gemini
usage require, and what would an overly broad role additionally (and unnecessarily) grant
access to?

---

# Series Roadmap
- **Book 1 (this book)** — Identity & Access
- **Book 2** — Application Vulnerabilities
- **Book 3** — Data Protection & Response
