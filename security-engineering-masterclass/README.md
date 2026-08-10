# Security Engineering Masterclass

**The second-heaviest overlap of any volume, after RAG.** `BACKEND_FUNDAMENTALS.md` §4.4
already covers JWT/OAuth2 theory, hashing vs encryption, and OWASP basics (injection, broken
access control, XSS, SSRF). `RESUME_DEFENSE_PACK.md` claim 4 and
`supabase-engineering-masterclass` cover this repo's real RLS + service-role bypass + JWKS
verification in depth. `genai-engineering-masterclass` Book 3 Part IV just covered AI security
(prompt injection) exhaustively. `PRODUCTION_OPERATIONS_MASTERY.md` and
`bug-hunter-toolkit-masterclass` Book 3 already cover incident response twice.

**This series does not repeat any of that.** Every book opens naming exactly what to read
instead. New, real territory: OAuth flow *mechanics* (not just theory), this repo's actual
step-up re-authentication code (a genuinely rich, previously-unquoted file), encryption and
key management, secrets management beyond `.env`, and cloud security/IAM — all uncovered
anywhere else in this documentation set.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Identity & Access](BOOK_1_IDENTITY_AND_ACCESS.md) | OAuth authorization-code flow + PKCE mechanics, this repo's real step-up re-auth signoff code, cloud IAM/least privilege | ~223 lines |
| [Book 2 — Application Vulnerabilities](BOOK_2_APPLICATION_VULNERABILITIES.md) | SQL injection/XSS/SSRF as real exploit-and-defense pairs with test payloads, secure coding as a continuous practice | ~225 lines |
| [Book 3 — Data Protection & Response](BOOK_3_DATA_PROTECTION_AND_RESPONSE.md) | Encryption at rest vs in transit, key management, secrets management beyond `.env`, AI-security and incident-response bridges | ~203 lines |

**Series complete.**
