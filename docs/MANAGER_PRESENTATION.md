# Manager Presentation

**Audience:** you, presenting this project to an Engineering Manager or non-technical stakeholder. **Prerequisites:** skim [PROJECT_OVERVIEW.md](./PROJECT_OVERVIEW.md). **Reading time:** this IS the 30–45 minute script.
**Related:** [INTERVIEW_GUIDE.md](./INTERVIEW_GUIDE.md) (if the audience gets technical) · [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) (the "lessons learned" section pulls from here)

**Format:** a literal script with speaking notes, timed. Read it once, then present from the section headers alone — the full text is there so you never freeze, not so you read verbatim.

---

## 0. Before you start (2 min prep, not part of the 30–45)

Have open: the live app (or `pnpm dev` running locally), this repo's file tree, and `docs/PRODUCTION_ENGINEERING.md`. Decide up front whether you're demoing the live product or walking through code — the script below assumes **both**, in that order (product first builds credibility, code second demonstrates depth).

---

## 1. Opening — the problem, in one breath (2 min)

> "Indian outpatient consultations average 2 to 5 minutes. In that window, the doctor is examining, diagnosing, prescribing, AND writing notes — usually by hand. The notes end up incomplete, or reconstructed from memory after the patient's left. Existing dictation tools assume American English — they fall apart on real Indian clinical speech, which mixes English, Hindi, and Hinglish in the same sentence. That's the actual, specific gap this fills."

**Speaking note:** don't say "AI medical scribe" first — say the problem first. Managers fund problems, not technologies.

## 2. Demo — the product (8–10 min)

Walk through, live if possible:
1. New session → consent gate (say: *"consent is a hard gate — no agreement, no session, and it's logged to an audit trail the database itself won't let anyone edit or delete"*).
2. Record a short test consultation (or play a pre-recorded one).
3. Stop → show the transcript appearing, then the SOAP note draft.
4. Review screen → point out autosave, the allergy-conflict warning if triggered, the follow-up date field.
5. Sign & Finalise → **pause here** and say: *"this step requires me to re-enter my password — that's not friction for its own sake, it's what makes this signature legally attributable under India's IT Act, the same reason a wet signature works — proof it was actually me, just now, not a stale login session."*
6. Show the finalized, locked note + the patient-facing plain-language summary.

**Speaking note:** narrate WHY at each step, not just WHAT — a manager remembers "there's a reason for that" more than "look, a button."

## 3. Architecture — 90 seconds, one diagram (3 min)

Show (or draw) this:

```mermaid
flowchart LR
    Doctor[Doctor's browser] --> Web[Next.js web app]
    Doctor --> API[Express API]
    API --> DB[(Postgres)]
    API --> ASR[Speech-to-text]
    API --> LLM[Gemini]
```

> "One API process does everything — serves requests AND runs background jobs. No separate worker, no Redis, no Kubernetes. That's not because I don't know those tools — it's because none of them solve a problem THIS system actually has at its current scale, and I can defend that with real numbers, not a guess."

**Speaking note:** if asked "why not Kubernetes/microservices," you now have the exact answer ready — see [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) and [SYSTEM_DESIGN.md §2](./SYSTEM_DESIGN.md) for the capacity math backing this up.

## 4. Production engineering — the actual differentiator (10 min)

This is the section that separates this from a tutorial project. Pick 3 of these (don't do all — 10 minutes isn't enough, and depth on 3 beats a shallow pass over 8):

- **Retry + circuit breakers:** *"If Gemini has a 2-second blip, the system retries automatically, twice, with backoff — then a circuit breaker stops hammering it if it's genuinely down, so every OTHER queued job doesn't waste time rediscovering the same outage."*
- **The durable job queue:** *"If this server restarts mid-transcription — a deploy, a crash — nothing is silently lost. The job is recorded in Postgres before any work starts, and picked back up automatically."*
- **The state machine bug:** *"Building an explicit rule for 'what statuses can a session legally move between' found a real bug: a doctor could abandon a session that was ALREADY digitally signed off — undoing a legally-binding signature with no error. That's now impossible, enforced at the code level, not just a convention."*
- **Optimistic locking:** *"Two browser tabs editing the same note used to silently overwrite each other. Now the second save gets a clear 'this changed elsewhere, reload' instead of silently losing the doctor's edits."*

**Speaking note:** for each one you pick, say the failure it prevents BEFORE the mechanism — managers care about risk avoided, not mechanism first.

## 5. Honest gaps — say them before you're asked (3 min)

> "I want to be upfront about what ISN'T here yet, because I think that's part of good engineering, not something to hide. There are no integration tests — the pure logic (state transitions, retry classification) is tested, but nothing exercises a full request against a real database yet, and that's a genuinely bigger lift I haven't rushed. It runs on one server instance — fine for the traffic it has today, not yet built for high availability. And backups are a manual script today, not automatic — appropriate for a free-tier, pre-revenue stage, with a clear, named point where that changes."

**Speaking note:** this section is not weakness — a manager who hears you name your own gaps unprompted trusts everything else you said more, not less. See [TESTING_STRATEGY.md §4](./TESTING_STRATEGY.md) and [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md) for the full, precise list if pressed for detail.

## 6. A lesson from actually making a mistake (3 min)

> "I'll tell you about one I got wrong and fixed, because I think it's the most honest thing I can show you. The landing page had fake hospital partnerships and fabricated doctor testimonials — invented to look impressive. When I did a real review of whether this was 'production ready,' I caught it, and removed it — replaced with claims I can actually stand behind. I'm telling you this because the discipline that catches a fake stat on a landing page is the SAME discipline that catches a race condition in a job queue — it's one skill, not two."

**Speaking note:** full story in [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) — this is one of the strongest, most differentiating things you can say in the whole presentation. Most candidates don't volunteer a real mistake; volunteering one you caught YOURSELF is rarer and more credible than one someone else caught for you.

## 7. Roadmap (2 min)

> "Near-term: ICD-10 coding suggestions, and expanding beyond Hindi/Hinglish to regional languages — Tamil, Telugu, Bengali. Further out: EMR integration via FHIR, so this plugs into hospital systems instead of living standalone. None of that requires re-architecting what's here — the provider-abstraction pattern used for the AI pipeline is exactly the seam a new integration would plug into."

## 8. Close — the one sentence to leave them with (30 sec)

> "The goal wasn't to build something that looks impressive from a distance — it was to build something where every decision, including every deliberate simplification, has a reason I can defend, and a clear point where that reason stops applying. I think that's a more useful signal of how I'll actually perform on a team than a longer feature list would be."

---

## Anticipated questions and strong answers

| Likely question | Strong answer (full depth in linked doc) |
|---|---|
| "Is this actually production-ready?" | "Tier by tier, not a single yes/no — safe for one doctor today, not yet for 10,000. Here's exactly what changes in between." → [MVP_VS_PRODUCTION.md](./MVP_VS_PRODUCTION.md), [FUTURE_SCALING.md](./FUTURE_SCALING.md) |
| "Why didn't you just use [some managed service]?" | Name the specific problem it solves, and whether this system has that problem yet, with a number. → [DESIGN_DECISIONS.md](./DESIGN_DECISIONS.md) |
| "What would break first under real load?" | `CONCURRENCY=1` and the single instance — both deliberate, both named, both with a measurable trigger to change. → [SYSTEM_DESIGN.md §6](./SYSTEM_DESIGN.md) |
| "What's your test coverage?" | Be precise: which specific pure-logic modules are tested, and the explicit statement that route-level integration tests are a real, named gap. → [TESTING_STRATEGY.md](./TESTING_STRATEGY.md) |
| "How long did this take you?" | Answer honestly with your own timeline — this document doesn't fabricate one for you. See [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) for the sequence of engineering passes, if that helps structure your answer. |
| "What are you most proud of?" | Pick ONE real bug you (or this process) found and fixed — specificity beats a general "the architecture" answer every time. |

---
**Next:** [LEARNING_JOURNEY.md](./LEARNING_JOURNEY.md) for the detailed timeline behind §6 and the anticipated-questions table above.
