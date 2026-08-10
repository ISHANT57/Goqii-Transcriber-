# Bug Hunter Toolkit Masterclass

**A different shape than every prior series** — this one is a tool-by-tool reference, not a
conceptual deep-dive. Where a concept is already covered elsewhere (incident response
methodology, log correlation IDs, `EXPLAIN ANALYZE`), this series points there and focuses
instead on the actual **tool** — what it's for, how to drive it, and when it's the right one
to reach for over its neighbors.

**Cross-references:** `PRODUCTION_OPERATIONS_MASTERY.md` owns the incident-response framework
and this repo's real structured logger. `BACKEND_FUNDAMENTALS.md` §4.1 owns query-plan
mechanics. `supabase-engineering-masterclass` Book 3 owns RLS-specific debugging via Studio
impersonation. Grounded where real — this repo's own `docs/VERIFICATION_GUIDE.md` has a real,
working `curl` + `jq` auth flow, quoted directly in Book 2.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Browser & Application Debugging](BOOK_1_BROWSER_AND_APPLICATION_DEBUGGING.md) | Chrome DevTools panel by panel, VS Code debugger, comparative heap snapshots, flame-graph profiling | ~224 lines |
| [Book 2 — API & Network Debugging](BOOK_2_API_AND_NETWORK_DEBUGGING.md) | Postman/Bruno, cURL walked through using this repo's real auth + health-check scripts, Wireshark/tcpdump, Burp/Charles/Fiddler, ngrok | ~210 lines |
| [Book 3 — System & Production Debugging](BOOK_3_SYSTEM_AND_PRODUCTION_DEBUGGING.md) | Docker debugging, SQL lock investigation, `jq`-based structured log analysis, the full incident-response decision tree | ~228 lines |

**Series complete.**
