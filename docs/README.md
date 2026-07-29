# Documentation

This folder is the single source of truth for this repository's engineering — superseding the root `README.md` wherever the two conflict (the root README describes an earlier, since-migrated architecture; see [OPERATIONS.md §8](./OPERATIONS.md)).

**Start here:** [MASTER_INDEX.md](./MASTER_INDEX.md) — full map, reading order, and a "by question you're asking" lookup table.

**In a hurry?**
- Presenting this project → [MANAGER_PRESENTATION.md](./MANAGER_PRESENTATION.md)
- Interviewing on it → [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md) then [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md)
- Joining as an engineer → [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) then [ARCHITECTURE.md](./ARCHITECTURE.md)
- Want the whole thing as one file → [COMPLETE_ENGINEERING_CASE_STUDY.md](./COMPLETE_ENGINEERING_CASE_STUDY.md) (also available as a PDF, `COMPLETE_ENGINEERING_CASE_STUDY.pdf`)

**How these documents relate:** each one covers a distinct angle and cross-references the others rather than repeating them — e.g., [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) explains *what* each pattern does and why; [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) explains *why that over the alternatives*; [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) explains what happens when it's put under real failure. If you find the same explanation duplicated across two documents, that's a bug in the docs — everything should link, not repeat.

**Pre-existing docs not part of this set:** `docs/compliance/DPDP_CHECKLIST.md` and `docs/legal/DPA_TEMPLATE.md` — compliance/legal documents, referenced from [SECURITY.md](./SECURITY.md) but maintained separately.
