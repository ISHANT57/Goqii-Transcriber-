# Security

**Audience:** security reviewers, engineers. **Prerequisites:** [ARCHITECTURE.md](./ARCHITECTURE.md). **Reading time:** ~18 min.
**Related:** [FAILURE_SCENARIOS.md §G](./FAILURE_SCENARIOS.md) (security failure modes) · [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) · `docs/compliance/DPDP_CHECKLIST.md`, `docs/legal/DPA_TEMPLATE.md` (compliance-specific, pre-existing)

This document uses this repository as the running example for every security control discussed — no generic OWASP-101 content without a direct tie to actual code.

## 1. Threat model (who, and what they want)

| Actor | Capability | What they'd want |
|---|---|---|
| Unauthenticated internet client | Can hit any public endpoint | Enumerate/scrape data, abuse AI-triggering endpoints to run up cost |
| A doctor (authenticated, legitimate) | Valid JWT for their own account | Accidentally or maliciously access another doctor's patients |
| A malicious insider with DB access | Direct Postgres access (bypasses the API entirely) | Tamper with consent records, alter a signed-off note |
| A client-side attacker (XSS, compromised browser extension) | Runs JS in a doctor's authenticated session | Exfiltrate a session token, act as that doctor |

## 2. Authentication

```mermaid
sequenceDiagram
    participant C as Client
    participant MW as requireAuth middleware
    participant JWKS as Supabase JWKS endpoint
    participant Net as Supabase Auth (network)

    C->>MW: Authorization: Bearer <jwt>
    MW->>MW: decodeProtectedHeader() — read alg
    alt asymmetric (ES256/RS256 — current default)
        MW->>JWKS: jwtVerify() using cached public key
    else legacy HS256
        MW->>MW: jwtVerify() using SUPABASE_JWT_SECRET
    end
    alt local verification succeeds
        MW-->>C: req.doctorId set, continue
    else no local verifier / verification throws
        MW->>Net: supabase.auth.getUser(jwt) [authoritative fallback]
        Net-->>MW: user or error
    end
```

**Why local verification, and why the fallback matters:** the hot path (4s status polling + chunk uploads during an active recording) previously called Supabase's GoTrue over the network on *every single request*. Verifying the JWT signature locally against the cached JWKS public key removes that round-trip — a real latency win. The network fallback exists so a misconfiguration (missing `SUPABASE_JWT_SECRET`, a JWKS fetch blip) **degrades to the old, slower-but-correct behavior rather than locking doctors out or accepting an invalid token**. `apps/api/src/lib/authToken.ts`.

**A subtlety worth defending in an interview:** what if local verification *throws* (not just "no verifier configured")? The code deliberately treats that as ambiguous — "could be a genuinely bad token OR a transient JWKS fetch issue" — and defers to the network check rather than guessing, because a false rejection (denying a legitimate doctor) and a false acceptance (accepting a forged token) are not symmetric risks; when unsure, fall back to the source of truth.

## 3. Authorization

**The single most important security fact about this codebase:** the API uses Supabase's **service-role key** for all database access — a credential that **bypasses Row Level Security entirely**. This means:

- RLS policies ([migration 0010](../supabase/migrations/0010_rls.sql)) are **defense-in-depth**, not the primary authorization control. They protect against a *direct* client using the anon/authenticated key — not against a bug in the API's own ownership checks.
- The **actual** authorization boundary is application code: every route that touches a specific resource fetches it scoped by `doctor_id = req.doctorId`, and 404s (not 403s — deliberately not revealing "this exists but isn't yours") if it doesn't match. See `getOwnedSession()`, `getOwnedPatient()` in the route files.

```mermaid
flowchart TB
    Req[Incoming request] --> Auth[requireAuth: verify JWT, set req.doctorId]
    Auth --> Route[Route handler]
    Route --> Own["getOwnedSession(req, id):\nSELECT * WHERE id=? \n then check row.doctor_id === req.doctorId"]
    Own -->|mismatch or missing| NotFound[404 — never reveals existence]
    Own -->|match| Proceed[Proceed with service-role query]
```

**Why this matters for a reviewer to understand:** if you only checked "is RLS enabled," you'd miss that RLS is *not actually enforced* for this API's own traffic — the real control is the `doctor_id` equality check repeated in every route. This is a legitimate, common pattern (service-role backends bypass RLS by design), but it means **every new route must remember the ownership check** — there's no framework-level guarantee. This is the kind of thing a code reviewer should specifically look for on every new endpoint.

## 4. Consent & attestation (the compliance-critical security controls)

| Control | Mechanism | Why it's a security control, not just compliance |
|---|---|---|
| **Hard consent gate** | `POST /sessions` rejects unless `consent.agreed === true` — enforced in the zod schema itself, not a separate check | Prevents a client bug from ever creating a session without recorded consent |
| **Immutable consent audit log** | `consent_log` table, `UPDATE`/`DELETE` blocked by a Postgres trigger unconditionally ([migration 0009](../supabase/migrations/0009_consent_log.sql)) | Even a compromised service-role key or a rogue admin **cannot** edit consent history — the DB itself refuses |
| **Attributable sign-off** | `POST /signoff` requires a **fresh** re-authentication (password/OTP within `REAUTH_MAX_AGE_SECONDS=300`), recorded with method/IP/user-agent | Prevents "someone left their laptop unlocked" from producing a legally-attributed signature; the `iat` claim proves the re-auth was *just now*, not a replayed old token |
| **Terminal state enforcement** | `final`/`abandoned` have zero outgoing transitions in the state machine | A signed-off record cannot be un-signed or abandoned by any code path, including future bugs — enforced structurally, not by convention |

## 5. Input validation & injection surface

| Surface | Control |
|---|---|
| Request bodies (2 endpoints) | zod schema validation (`validateBody`) — see [DESIGN_DECISIONS.md ADR-14](./DESIGN_DECISIONS.md) for why not all endpoints yet |
| SQL injection | Not directly possible via the Supabase JS client (parameterized under the hood); the two Postgres *functions* (migration 0018) take a single typed `uuid` parameter, no string concatenation |
| File upload | `multer.memoryStorage()`, 10MB cap, `contentType` from the client is trusted for storage metadata only (not executed) |
| XSS | React's default JSX escaping; no `dangerouslySetInnerHTML` in the reviewed components |

## 6. Rate limiting as a security control

Covered in depth in [PRODUCTION_ENGINEERING.md §11](./PRODUCTION_ENGINEERING.md) and [DESIGN_DECISIONS.md ADR-?](./DESIGN_DECISIONS.md) — the security-relevant summary: `doctorOrIpKey()` buckets by a JWT's `sub` claim **without verifying it**, which is safe *only* because `requireAuth` (which does verify) still gates the actual route. The real security bug this pass caught: `express-rate-limit` v8 flagging bare `req.ip` as an IPv6 rate-limit bypass vector, fixed with the library's `ipKeyGenerator` helper (see [FAILURE_SCENARIOS.md #46](./FAILURE_SCENARIOS.md)).

## 7. Transport & headers

- `helmet()` — baseline headers (HSTS, `X-Content-Type-Options`, frameguard).
- CORS locked to a single configured origin (`WEB_ORIGIN`), not a wildcard.
- `app.set("trust proxy", 1)` — trusts exactly one upstream proxy (Render's), so `req.ip` and the rate limiter see the real client address, not the proxy's — misconfiguring this (trusting more hops than actually exist) is a common rate-limit-bypass mistake, avoided here by setting the exact hop count rather than `true`.

## 8. Secrets handling

| Secret | Where it lives | Never exposed to |
|---|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Render env var, `.env` locally (gitignored) | The browser — only `NEXT_PUBLIC_*`-prefixed vars reach the client bundle |
| `GEMINI_API_KEY` | Same | Same |
| ASR vendor keys | Same | Same |
| `.env` files | Gitignored (`.gitignore`) | Version control |

**Gap, disclosed:** no secrets *rotation* mechanism or manager (Vault, AWS Secrets Manager) — a single-developer, free-tier project reasonably relies on manual rotation via the hosting platform's dashboard. See [FUTURE_SCALING.md](./FUTURE_SCALING.md) for when this changes.

## 9. What's NOT built, and why that's a reasonable call today

| Not built | Why reasonable at this scale | When it stops being reasonable |
|---|---|---|
| WAF | Free-tier hosting, low traffic, no history of attack | Real attack traffic observed, or a compliance requirement mandates it |
| Third-party penetration test | Cost, and no paying customers/regulatory trigger yet | Before any real clinical pilot with paying customers |
| SOC2/ISO 27001 audit | Same — and this project's own landing page previously (falsely) claimed ISO 27001 before this was corrected (see [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md)) | Enterprise customer contracts requiring it |
| Secrets manager with rotation | One process, one developer | A team/fleet needing coordinated rotation |
| Full audit logging of every read (not just consent/signoff) | Cost/complexity disproportionate to current risk | A compliance regime requiring full access logs |

---
**Next:** [PERFORMANCE.md](./PERFORMANCE.md), or [FAILURE_SCENARIOS.md §G](./FAILURE_SCENARIOS.md) for security failure modes specifically.
