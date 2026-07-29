# Master Index

The complete map of this documentation set. Read in the "Learning order" column for a first pass; use this table as a lookup afterward.

| # | Document | Purpose | Audience | Prerequisites | Reading time | Key takeaway |
|---|---|---|---|---|---|---|
| 1 | [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) | Business problem, product, stack, folder structure | Everyone | None | 12 min | Why this exists and what it does |
| 2 | [ARCHITECTURE.md](./ARCHITECTURE.md) | Full HLD/LLD, every lifecycle (request, recording, queue, storage, AI, data, error, recovery) | Engineers joining the project | #1 | 25 min | How every subsystem actually works, with diagrams |
| 3 | [SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md) | Requirements → capacity → API → data model → bottlenecks, interview-style | Interview prep, reviewers | #2 | 20 min | The "design this from scratch" walkthrough |
| 4 | [PRODUCTION_ENGINEERING.md](./PRODUCTION_ENGINEERING.md) | Every resilience/production pattern, 10-field breakdown each | Engineers, reviewers | #2 | 35 min | Canonical detail on every "why is this here" |
| 5 | [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) | ADR-style: alternatives compared for every major choice | Anyone asking "why this, not that" | #4 | 20 min | The comparison table behind each decision |
| 6 | [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) | 5-tier comparison across 18 dimensions | Managers, interviewers | #4 | 15 min | Where this repo sits, honestly, dimension by dimension |
| 7 | [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) | 50 concrete failures, 8-field table each | Reference — SRE/interview drilling | #2 | 30 min (reference) | What breaks, how it's caught, how it recovers |
| 8 | [SECURITY.md](./SECURITY.md) | Threat model, auth, authorization, RLS, consent/attestation | Security reviewers | #2 | 18 min | Service-role bypasses RLS — app-enforced ownership is the real control |
| 9 | [PERFORMANCE.md](./PERFORMANCE.md) | Real measured numbers, the base64 regression story, N+1 fixes | Engineers | #2 | 15 min | Median vs. mean, and a real regression found by reading, not testing |
| 10 | [OPERATIONS.md](./OPERATIONS.md) | Deploy topology, runbooks, known documentation debt | Whoever runs this | #2 | 15 min | How to deploy, backup, and diagnose a stuck session |
| 11 | [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) | What's tested, what's not (named honestly), the fake-timers lesson | Engineers | #4 | 12 min | Test the riskiest new logic, not for coverage % |
| 12 | [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md) | Every concept taught from zero, tiered Beginner→Staff | You, studying | None | 45 min | The teaching document — read before Q&A drilling |
| 13 | [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md) | 44 full-depth Q&As across 12 categories | You, drilling | #12 | Reference | Question/answer/follow-ups/tradeoffs/mistakes per entry |
| 14 | [MANAGER_PRESENTATION.md](./MANAGER_PRESENTATION.md) | A scripted 30–45 min presentation, timed | You, presenting | #1, #4 | 30–45 min (as delivered) | What to say, in what order, with anticipated Q&A |
| 15 | [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) | The real timeline — 8 stages, how bugs were actually found | Anyone wanting the honest history | None | 10 min | Building the safety mechanism found the bug, 3x over |
| 16 | [FUTURE_SCALING.md](./FUTURE_SCALING.md) | 1 → 1M users, tier by tier | Engineers, interviewers | #3, #6 | 15 min | Patterns don't change with scale; where shared state lives does |
| 17 | [GLOSSARY.md](./GLOSSARY.md) | Every repo-specific term, once | Anyone | None | 5 min (lookup) | Look here before asking "what does X mean" |
| 18 | [COMPLETE_ENGINEERING_CASE_STUDY.md](./COMPLETE_ENGINEERING_CASE_STUDY.md) | All of the above, combined, one TOC | Anyone wanting one file | All | ~3 hrs (full read) | The whole book |

## Recommended learning order

**First pass (2 hours):** #1 → #2 → #4 → #6 → #12
**Interview prep (add):** #3 → #7 → #13 → #16
**Presenting to a manager:** #1 → #14 (script) → #15 (if asked for the story)
**Deep technical review:** #5 → #8 → #9 → #10 → #11

## By question you're actually asking

| You want to know... | Go to |
|---|---|
| "What does this app do?" | [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md) |
| "How is it built?" | [ARCHITECTURE.md](./ARCHITECTURE.md) |
| "Why did you build it that way and not another way?" | [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) |
| "Is it actually production-ready?" | [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) |
| "What could go wrong?" | [FAILURE_SCENARIOS.md](./FAILURE_SCENARIOS.md) |
| "Is it secure?" | [SECURITY.md](./SECURITY.md) |
| "How do I run/deploy/back it up?" | [OPERATIONS.md](./OPERATIONS.md) |
| "What's tested?" | [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) |
| "Teach me the concepts" | [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md) |
| "Quiz me" | [INTERVIEW_QA_MASTER.md](./INTERVIEW_QA_MASTER.md) |
| "Help me present this" | [MANAGER_PRESENTATION.md](./MANAGER_PRESENTATION.md) |
| "What's the real story, mistakes included?" | [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) |
| "What happens at scale?" | [FUTURE_SCALING.md](./FUTURE_SCALING.md) |

---
See [README.md](./README.md) for how to navigate this folder day-to-day.
