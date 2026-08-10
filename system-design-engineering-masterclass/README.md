# System Design Engineering Masterclass

**Heavy overlap, handled the same way as RAG and Security.** `interview-material/SYSTEM_
DESIGN_WORKBOOK.md` already has the full HLD framework, back-of-envelope numbers, this repo's
own transcriber redesigned from scratch, scale-up questions, and 7 classic case studies.
`OOD_LLD_MASTERY.md` already covers LLD deeply — SOLID via this repo's real code, design
patterns, and 7 classic LLD problems. **Not repeated here.** New, real territory: CAP theorem
properly explained (not just the one-line vocabulary mention it gets elsewhere), distributed
systems fundamentals (consensus, 2PC, idempotency at scale), microservices vs. monolith with
this repo's own real architectural choice as the case study, event-driven architecture, and
the skill of moving between HLD and LLD altitude within one interview.

**The best find in this volume:** `docs/FUTURE_SCALING.md` — a real, already-written 1-to-
1,000,000-users scaling table for this exact repo, never quoted in any prep material until
now. Its central insight — correctness patterns stay unchanged at every tier; only *where
shared state lives* changes — grounds most of this series.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — CAP Theorem & Distributed Systems Fundamentals](BOOK_1_CAP_THEOREM_AND_DISTRIBUTED_SYSTEMS.md) | CAP properly explained (not "pick any two"), consensus/2PC, distributed idempotency, grounded in this repo's real scaling table | ~167 lines |
| [Book 2 — Architectural Styles](BOOK_2_ARCHITECTURAL_STYLES.md) | Microservices vs monolith using this repo's own documented reasoning as the case study, event-driven architecture vs this repo's real (deliberately non-event-driven) job queue | ~187 lines |
| [Book 3 — Fault Tolerance, Sharding & the HLD↔LLD Skill](BOOK_3_FAULT_TOLERANCE_SHARDING_AND_THE_HLD_LLD_SKILL.md) | Bulkheads/redundancy, database sharding strategies, and the practiced skill of moving between system-design and class-design altitude in one interview | ~221 lines |

**Series complete.**
