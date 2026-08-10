# Security Engineering Masterclass
## Book 3 — Data Protection & Response

**Cross-references, brief on purpose:** AI security (prompt injection) is fully covered in
`genai-engineering-masterclass` Book 3 Part IV. Incident response methodology is fully covered
in `PRODUCTION_OPERATIONS_MASTERY.md` and `bug-hunter-toolkit-masterclass` Book 3 Part IV —
this is the **third** time incident response would be covered in this documentation set, so
this book adds only the security-specific angle neither prior treatment addresses. Real depth
in this book: encryption and key management, and secrets management beyond `.env`.

---

## Production Story
A database backup, containing every patient's clinical data, sits in cloud storage —
**unencrypted**. The storage bucket itself is access-controlled correctly, so this looks fine
under normal operation. Then a misconfiguration briefly makes the bucket publicly listable —
a real, common cloud-security incident category. **With encryption at rest, that
misconfiguration exposes ciphertext, unreadable without a separate key. Without it, the
misconfiguration exposes everything, directly.** Access control and encryption are different,
independent layers of defense — this book's Part I is built around exactly that distinction.

---

# Part I — Encryption: At Rest, In Transit, and Key Management

## The two contexts, and why they need genuinely different solutions
- **In transit** — data moving over a network (a browser to your API, your API to Supabase).
  Solved by TLS (`CS_FUNDAMENTALS_OS_NETWORKING.md`'s TLS handshake section) — this repo's
  entire stack runs over HTTPS by default via its managed platforms.
- **At rest** — data sitting in a database, a file, a backup, genuinely idle. **A separate
  concern TLS does nothing for** — the Production Story's exact gap. Solved by database-level
  or storage-level encryption (most managed providers, including Supabase's underlying
  Postgres, offer this by default at the infrastructure layer) or, for especially sensitive
  fields, application-level encryption of specific columns before they're ever written.

## Symmetric vs. asymmetric, restated for encryption specifically
`JAVASCRIPT_TYPESCRIPT_MASTERY.md`'s TLS discussion already covers this pairing for the
handshake; restated for general-purpose encryption: **symmetric** (one shared key, both
encrypts and decrypts, fast) is right for encrypting bulk data at rest; **asymmetric**
(public/private key pair) is right when two parties who've never securely shared a secret need
to establish trust — which is *why* TLS uses asymmetric crypto only briefly, to establish a
shared symmetric key, then switches to symmetric for the actual bulk data transfer (cheaper
per byte).

## Key management — the part that's harder than the encryption algorithm itself
Encryption is only as strong as the secrecy of its key — **key management**, not the
encryption algorithm's mathematics, is where real systems actually fail:
- **Rotation** — a key used indefinitely means a single compromise is permanent; periodic
  rotation limits the blast radius of any eventual leak to the window since the last rotation
- **A KMS (Key Management Service)** — AWS KMS, Google Cloud KMS — stores and manages
  encryption keys separately from the data they protect, with its own access control and audit
  log, so a database compromise alone doesn't automatically also compromise the keys protecting
  its most sensitive fields
- **Never storing the key alongside the data it encrypts** — the single most basic, most
  commonly violated rule; a key stored in the same database as the ciphertext it protects
  provides essentially no real protection against a full database compromise

## Common mistakes
- **Encrypting at rest and calling data protection "done"** — access control and encryption
  are independent layers; a compromised set of valid credentials bypasses encryption at rest
  entirely (the data gets decrypted normally, exactly as an authorized user would see it) —
  encryption protects against a *storage-level* leak, not a *credential*-level compromise.
- **Storing an encryption key in the same place as the data it protects** — defeats the
  purpose; the key needs genuinely separate custody (a KMS, a separate secrets store) to
  provide real protection against a single point of compromise.
- **Never rotating keys** — an indefinitely-used key means one compromise, ever, anywhere in
  its lifetime, is a permanent problem.

## Mental model
**Encryption at rest is a locked safe. Access control is who's allowed in the room the safe
sits in. A misconfigured access control leaves the room open — encryption is what still
protects the contents even then, but only if the safe's key isn't also sitting in the room.**

## Cheat sheet
```
In transit → TLS (already covered, CS_FUNDAMENTALS_OS_NETWORKING.md). At rest → separate concern, separate solution.
Symmetric → fast, bulk data. Asymmetric → establishing trust between parties with no shared secret.
KMS → keys managed and audited SEPARATELY from the data they protect — never store a key beside its ciphertext
Rotate keys periodically → limits any single compromise's blast radius to the window since last rotation
```

## Exercise
For this repo's own `session-audio` storage bucket (real, per `supabase-engineering-masterclass`
Book 2), argue whether encryption at rest (beyond whatever Supabase provides by default at the
infrastructure layer) is warranted for this specific data, given its clinical sensitivity —
what would application-level encryption of the audio files buy beyond the platform's own
storage-level encryption?

---

# Part II — Secrets Management: Beyond `.env`

## Why `.env` is fine at this repo's actual scale, and where it stops being enough
A `.env` file (this repo's real approach, `codebase-reverse-engineering-series` Book 2)
is simple and correct for a small team, a handful of services, and secrets that don't need
fine-grained per-secret access control or automatic rotation. **The real threshold where it
stops being enough:** many services needing different subsets of secrets, secrets that need
automatic rotation without a manual redeploy, or an audit requirement for "who accessed this
secret, when" — none of which a flat `.env` file provides.

## Vault/KMS-style secrets management — what it adds
A dedicated secrets manager (HashiCorp Vault, AWS Secrets Manager, Google Secret Manager)
provides: **dynamic secrets** (a database credential generated on-demand with a short TTL,
rather than a permanent, shared credential every service holds indefinitely), **fine-grained
access policies** (which specific service/identity can read which specific secret), and an
**audit log** of every access — none of which a flat file can offer, since a `.env` file
grants whoever can read it access to everything in it, with no per-secret distinction or record.

## This repo's own real secrets, examined through this lens
`SUPABASE_SERVICE_ROLE_KEY` (real, per `.env.example`) is functionally a database superuser
credential (`supabase-engineering-masterclass` Book 3's own framing) — **held as a single,
long-lived, non-rotating environment variable today.** This is a completely reasonable choice
at this repo's actual scale, but it's worth stating precisely what a dedicated secrets manager
would add if this system grew: automatic rotation (limiting a leak's blast radius, per Part
I's key-rotation principle, applied to this specific credential), and an audit trail of
exactly when and from where this specific key was actually used.

`GOOGLE_APPLICATION_CREDENTIALS` (Book 1's service-account file) is already a step *toward*
better secrets hygiene than a flat API key — a file-based, provider-issued credential with its
own IAM scoping — but it's still a long-lived file sitting on disk, not a dynamically-issued,
short-TTL credential a KMS-integrated system would provide.

## Common mistakes
- **Adopting a full secrets-management platform prematurely**, for a team/scale where `.env`
  genuinely still serves the need — real operational overhead for a problem not yet present,
  the same over-engineering instinct flagged throughout this entire documentation set.
- **Never having a plan for what secrets rotation would even look like**, even while still on
  `.env` — knowing which secrets are rotatable, and how, before an actual leak forces the
  question under real time pressure.
- **Treating a `.env.example` file's mere existence as sufficient secrets hygiene** — it
  documents *what* secrets exist, not *how* they're protected, rotated, or audited.

## Mental model
**`.env` is a shared house key everyone on the team has a copy of — simple, works fine for a
small household. A secrets manager is a smart lock system that knows exactly who opened which
door, when, and can revoke one specific person's access without re-keying the whole house.**

## Cheat sheet
```
.env → simple, correct at small scale, no per-secret access control or audit trail
Vault/AWS Secrets Manager/Google Secret Manager → dynamic secrets, fine-grained access, full audit log
This repo's SUPABASE_SERVICE_ROLE_KEY → a real, reasonable-at-scale choice; know what a KMS would ADD if it grew
```

## Exercise
For this repo, design the migration path from `.env`-based secrets to a dedicated secrets
manager, assuming the team grows to 15 engineers and 5 services. What's the first secret
you'd migrate, and why that one specifically before the others?

---

# Part III — AI Security & Incident Response: Brief Bridges

## AI Security
Full depth — direct vs. indirect prompt injection, privilege separation, human-in-the-loop for
high-stakes agent actions — is in `genai-engineering-masterclass` Book 3 Part IV. **The one
connection worth making here, not there:** prompt injection is, structurally, a form of
**injection** — the same OWASP category as this book's own SQL injection chapter (Part I of
Book 2), just at a different layer (natural-language instructions to a model, instead of
syntax to a database parser). Recognizing that both are the same underlying failure pattern —
untrusted input being interpreted as instructions instead of data — is a genuinely strong
thing to say in an interview connecting "classic" and "AI-era" security.

## Incident Response — the security-specific angle
`PRODUCTION_OPERATIONS_MASTERY.md`'s detect→mitigate→root-cause→prevent framework applies
directly to security incidents too — with two real, security-specific additions neither
general-incident treatment covers:
- **Forensic preservation** — a security incident often needs evidence preserved for later
  investigation (logs, the exact state of a compromised system) **before** remediation
  destroys it — a real tension with the "mitigate first" instinct from the general framework,
  since restarting a compromised instance (a normal mitigation) can also destroy forensic
  evidence of exactly how it was compromised.
- **Breach notification obligations** — many jurisdictions (and this repo's own DPDP
  compliance context) impose **legal, time-bound** notification requirements once a data
  breach is confirmed — a real deadline that doesn't exist for a purely technical incident,
  and one that needs to be known *before* an incident, not looked up during one.

## Common mistakes
- **Restarting/wiping a compromised system immediately**, per the general "mitigate first"
  instinct, without considering whether forensic evidence needs preserving first — the right
  call depends on severity and whether root-cause investigation genuinely requires that state.
- **Not knowing breach-notification deadlines in advance** — discovering a legal notification
  clock during an actual incident, under pressure, is far worse than knowing it beforehand.

## Cheat sheet
```
Prompt injection = the SAME failure pattern as SQL injection — untrusted input as instructions, not data
Security incidents need FORENSIC PRESERVATION before remediation — a real tension with "mitigate first"
Breach notification deadlines are LEGAL and TIME-BOUND — know them before an incident, not during one
```

## Exercise
For this repo's own clinical-data context (DPDP-regulated), research (or reason from the
compliance docs already in `docs/`) what breach-notification timeline would apply if patient
data were confirmed exposed — and design the first three actions you'd take that account for
both forensic preservation and that legal clock simultaneously.

---

# Series Complete
- Book 1 — Identity & Access
- Book 2 — Application Vulnerabilities
- **Book 3 (this book)** — Data Protection & Response
