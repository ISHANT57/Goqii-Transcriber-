# Supabase Engineering Masterclass

**Why this series is the best-grounded of the four.** This repo doesn't just use Supabase — it
uses it deeply and unusually well: 21 real migrations, RLS across every clinical table, a
database-trigger-enforced append-only audit log, and a JWT verification system that was
deliberately rewritten to stop hitting the network on every request. Nearly every example
below is quoted directly from code that ships, not invented for teaching purposes.

**Cross-references, not duplication:** `RESUME_DEFENSE_PACK.md` claim 4 already covers RLS +
the service-role bypass + the append-only consent log as an interview answer.
`DATA_LAYER_MASTERY.md` covers SQL and migration discipline generally.
`BACKEND_FUNDAMENTALS.md` covers JWT/OAuth2 theory. This series points to those rather than
repeating them, and goes deep on what's uncovered: Supabase's specific architecture, Storage,
local development, and — honestly flagged — Edge Functions and Realtime, which this repo does
**not** use, so those sections are general patterns, not repo-verified claims.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Architecture, Auth, Database, Migrations](BOOK_1_ARCHITECTURE_AUTH_DATABASE_MIGRATIONS.md) | The foundational layer — grounded almost entirely in real code, including a documented JWKS performance rewrite | ~255 lines |
| [Book 2 — RLS & Policies, Storage, Realtime, Edge Functions](BOOK_2_RLS_STORAGE_REALTIME_EDGE_FUNCTIONS.md) | Real RLS policy SQL (the `USING`/`WITH CHECK` distinction), a real storage abstraction, Realtime/Edge Functions honestly flagged as unused here | ~327 lines |
| [Book 3 — Local Dev, Deployment, Scaling, Security, Debugging](BOOK_3_LOCAL_DEV_DEPLOYMENT_SCALING_SECURITY_DEBUGGING.md) | The `auth.users` seeding gotcha, connection pooling, RLS impersonation debugging | ~344 lines |

**Series complete.**
