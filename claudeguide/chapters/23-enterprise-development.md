# Chapter 23 — Enterprise Development with Claude

> **Part X — Claude at Scale · Chapter 23 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Drive Claude productively across a **large monorepo** — feeding it the right slice
   of a codebase instead of drowning it in the whole thing.
2. Run **architecture and code reviews** that actually catch bugs, using the
   **report-everything-then-filter** pattern and **fresh-context adversarial
   verification** instead of naive self-review.
3. Wire Claude into **CI/CD** safely, with the right permissions, non-interactive
   flags, and human gates.
4. Use Claude for **test generation, documentation, large-scale refactors and
   migrations, debugging, and security review** — and know the failure mode of each.
5. Apply a **production-readiness checklist** and set up the **governance,
   auditability, and data-handling** controls an enterprise will demand before Claude
   touches its source.

## Prerequisites
- Chapters 1–2 (model family, the three levers, `effort`, adaptive thinking,
  self-reflection vs. external critique).
- Chapter 11–12 (tool use and agents) help but aren't required.
- Familiarity with a real codebase, Git, and a CI system (GitHub Actions, GitLab CI,
  Jenkins, etc.).

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P23.1** — Add a Claude code-review job to a real PR pipeline that posts findings
  as inline comments with a **confidence + severity** on every one, and filters to
  high-severity downstream.
- **P23.2** — Take a genuine 500+ file service and have Claude produce an
  architecture map and a prioritized refactoring plan, grounding every claim in a
  file path.

## Exercises
Six, from recall to a governance design decision.

## Common mistakes this chapter inoculates against
- Pasting an entire monorepo into context and wondering why the answer is vague.
- Asking one model to "only report high-severity bugs" — and quietly destroying its
  recall.
- Trusting a model's review of code the *same* model just wrote.
- Letting a CI agent run with write permissions and no human gate.
- Treating "Claude wrote tests" as "the code is tested."
- Forgetting that enterprise adoption is blocked by *governance*, not capability.

---

## 23.1 The core problem: a monorepo does not fit in a mindset

An enterprise codebase is not a hard problem because it's large in *tokens* — modern
Claude models have 1M-token context windows (Chapter 1), and Claude Code can operate
on repositories far bigger than that by reading files on demand. It's a hard problem
because of **signal-to-noise**. A 4-million-line monorepo contains, for any given
task, maybe 2,000 relevant lines and 3,998,000 lines of distraction. The engineering
skill is **retrieval and scoping**, not stuffing.

Recall "context rot" from Chapter 1: beyond a point, *more* context **hurts** — the
relevant signal gets buried and attention degrades across a huge window. So the first
discipline of enterprise work is counterintuitive:

> **Give Claude the smallest context that fully specifies the task.** Not the most —
> the *right*. A precise 15-file slice beats a vague 1,500-file dump every time, and
> costs a fraction of the tokens.

### How the pieces map

| Need | Mechanism | Why it beats "paste everything" |
|---|---|---|
| Find where something lives | Agentic search (grep/glob tools), or a subagent | Reads excerpts, returns paths — cheap, current |
| Understand a subsystem | Point Claude at a directory + entry points | Bounded scope, high signal |
| Durable project facts | `CLAUDE.md` project memory | Loaded every session; no re-explaining |
| Cross-cutting change | A refactor plan first, then scoped edits | Model plans on a map, edits on a slice |
| Huge one-shot analysis | 1M context, *deliberately* filled | Only when the whole slice is genuinely relevant |

**WHY this matters for cost:** every token in context is billed and attended to.
On a monorepo, undisciplined context is where enterprise Claude bills balloon. A
well-scoped review of a 400-line PR might cost cents; the same review with the entire
repo pasted "for context" can cost dollars *and* return a worse answer.

**WHEN to actually use the full 1M window:** when the whole slice is relevant — a
single large generated file, a full migration's worth of related modules, a long
transcript. Not as a substitute for retrieval.

---

## 23.2 Architecture and code review: the pattern that actually works

This is the highest-value and most misunderstood enterprise use of Claude. Two
findings from how current models behave (early 2026) should reshape how you do it.

### Finding 1 — "only report high-severity issues" destroys recall

Modern Claude models follow instructions **literally**. If you tell a reviewer
"only report high-severity bugs," the model applies that filter *while it reasons* —
it suppresses medium findings early, and in doing so often talks itself out of
genuine bugs it would otherwise have surfaced. You asked for precision and got a
**recall collapse**.

The fix is a division of labor:

> **Report-everything-then-filter.** Instruct the model to report **every** issue it
> finds, each tagged with an explicit **confidence** (how sure it is) and **severity**
> (how bad if real). Do the filtering **downstream**, in code — show only
> high-severity, or high-confidence-high-severity, to the human. The model's job is
> *recall*; your pipeline's job is *precision*.

### Finding 2 — self-review shares the author's blind spots

From Chapter 2: self-reflection improves an answer *within its own worldview*;
**external critique attacks it from outside**. A model reviewing code it just wrote
shares the assumptions that produced the bug. The stronger pattern is
**fresh-context adversarial verification**: a *separate* Claude call, with **no
memory of writing the code**, given a skeptical instruction — "assume there is at
least one bug; find what's wrong." Because it doesn't share the original's
assumptions, it catches classes of error self-review misses.

```mermaid
flowchart TD
    A[Diff / PR] --> B[Reviewer call<br/>fresh context]
    B --> C["Report ALL findings<br/>each: {severity, confidence, file:line, fix}"]
    C --> D{Downstream filter<br/>in code}
    D -- high severity --> E[Post as PR comment]
    D -- low/medium --> F[Log only / dashboard]
    E --> G[Human reviewer decides]
    B -. adversarial prompt .-> H["'assume ≥1 bug exists'"]
```

### A review prompt skeleton

```text
You are reviewing a pull request. You did NOT write this code.
Assume there is at least one bug; your job is to find problems, not to praise.

Report EVERY issue you find. Do not self-filter by severity.
For each finding, output JSON:
  { "file": "...", "line": 123,
    "severity": "high|medium|low",
    "confidence": "high|medium|low",
    "category": "correctness|security|perf|maintainability",
    "explanation": "...",
    "suggested_fix": "..." }

Prioritize correctness and security bugs. Do not report style unless it
causes a real defect.
```

Then your CI code parses the JSON and applies the severity/confidence gate. This is
**structured outputs** (Chapter 1's `output_config.format`) doing real work: a machine
-parseable review that a pipeline can filter deterministically.

| Approach | Recall | Precision | Where precision comes from |
|---|---|---|---|
| "Only report high-severity" (naive) | **Low** (model self-suppresses) | Medium | The model (badly) |
| Report-all + downstream filter | **High** | High | Your code |
| Self-review by the authoring context | Low–Medium | Medium | Shared blind spots |
| Fresh-context adversarial reviewer | **High** | High | Independent worldview |

**TOKEN COST / TRADE-OFF:** the adversarial reviewer is a *second* model call, so you
pay roughly twice for the review step, and reporting-everything produces more output
tokens than a filtered list. Both are cheap relative to a production bug. Run the
reviewer at `high` (or `xhigh` for security-critical diffs); run it on the **diff**,
not the whole repo, to keep input tokens bounded.

---

## 23.3 CI/CD integration

Claude Code is Anthropic's agentic coding tool (CLI + IDE/desktop/web) and it runs
**non-interactively** in a pipeline. The design goals are the same as any CI robot:
deterministic invocation, bounded permissions, auditable output, and a human gate on
anything that merges or deploys.

```mermaid
flowchart LR
    A[Push / PR opened] --> B[CI runner]
    B --> C[claude -p review prompt<br/>--permission-mode plan]
    C --> D[Structured findings JSON]
    D --> E{Severity gate}
    E -- high --> F[Fail check + inline comments]
    E -- none --> G[Pass check]
    F --> H[Human review]
    G --> H
    H --> I{Approved?}
    I -- yes --> J[Merge → deploy pipeline]
    I -- no --> A
```

Practical rules for CI:

- **Run read-only by default.** For review, the agent needs to *read* the diff and
  *write a comment* — not modify the tree. Use a plan/read permission mode; grant
  write only to jobs that are supposed to change code (e.g. an autofix job on a
  branch), never on the path to `main`.
- **Non-interactive flags only.** No prompts that block. Pipe the prompt in; capture
  structured output; never invoke anything that opens an editor.
- **Pin the model and effort** per job so cost and behavior are reproducible. A review
  job at `high`; a docs job at `medium`; a triage/labeling job at `low` on Haiku.
- **Budget guardrails.** Set max-token and timeout ceilings. A runaway agent on a huge
  repo is a cost incident.
- **Human gate before merge/deploy.** Claude's output is an input to review, not an
  approver. Enterprises will (rightly) require a person on the merge.

**WHEN NOT to use Claude in CI:** as a *blocking* gate that fails builds on
low-confidence findings — you'll train the team to ignore it. Post findings, surface
high-severity ones prominently, but let humans decide what blocks.

---

## 23.4 Testing and test generation

Claude generates tests well and fast, but there is a trap worth naming loudly:

> **A model that writes both the code and its tests can encode the same wrong
> assumption in both.** The test passes; the bug ships. "Claude wrote tests" is not
> "the code is correct."

HOW to do it well:

- **Generate tests against the *spec*, not the implementation.** Give the reviewer/
  test-writer the requirements and the function signature, and have it derive cases —
  especially edge and failure cases — from the contract, not by reading the code and
  restating what it already does.
- **Separate author and tester** where correctness matters, mirroring §23.2: a
  fresh-context call writes adversarial tests ("find inputs that break this").
- **Verify tests actually fail on the bug.** A test that never fails tests nothing.
  Where possible, run the suite (Claude Code can execute it) and confirm coverage and
  red-to-green behavior, not just that files were created.
- **Use tests as the ground-truth check** for refactors (§23.6): the green suite is
  your objective signal that behavior is preserved, exactly the "verify outside the
  model's own reasoning" principle from Chapter 2.

**TOKEN COST:** test generation is output-heavy (output ~5× input price). For large
suites, generate per-module rather than one giant call, and cache the shared context
(the spec, conventions) via prompt caching (Chapter 22 / Chapter 24).

---

## 23.5 Documentation generation

Documentation is one of the highest-ROI, lowest-risk uses — the cost of a wrong
sentence is low and easily corrected, and Claude is strong at reading code and
explaining intent.

- **API/reference docs** from signatures and types: reliable, cheap, keep it close to
  the code (docstrings, README fragments).
- **Architecture overviews and onboarding docs**: strong, but **ground them** — have
  Claude cite file paths for every structural claim so a human can verify, and so it
  can't hallucinate a component that doesn't exist.
- **Changelogs / PR summaries**: generate from the diff; excellent in CI.
- **WHEN NOT:** authoritative *security* or *compliance* documents where a subtle
  wrong claim carries legal weight — draft with Claude, but a human owns the final
  word.

A durable pattern: keep a **`CLAUDE.md`** at the repo (and package) level with the
project's conventions, architecture notes, and "how we do things." It's project
memory loaded every session — it doubles as living documentation *and* makes every
future Claude interaction sharper without re-explaining the codebase.

---

## 23.6 Refactoring and migration at scale

This is where enterprises get the most leverage and the most danger. A framework
upgrade, a language-version bump, an API migration across 800 call sites — tedious for
humans, mechanical enough for a model, risky enough to need structure.

The professional pattern is **plan globally, edit locally, verify continuously**:

1. **Map first.** Have Claude produce an inventory: every call site, every pattern to
   change, grouped by risk. Ground each in a file path. This is analysis, not editing.
2. **Plan the sequence.** Order the work so the codebase stays green between steps
   (leaf modules first, shared interfaces last, or behind a shim).
3. **Edit in bounded batches.** One pattern or one module at a time, each a reviewable
   commit — not a 4,000-file mega-diff no human can review.
4. **Verify after every batch** against the ground-truth test suite. Behavior
   preserved is an *objective* signal, not the model's say-so.
5. **Adversarial review** the mechanical edits — models make consistent, *systematic*
   mistakes in migrations (miss an overload, mis-handle one edge shape 400 times).

| Migration style | Fits Claude well? | Guardrail |
|---|---|---|
| Mechanical, well-defined (API rename, import path) | **Yes** | Test suite + batch review |
| Semantic (ORM swap, async rewrite) | Partly | Plan + human review each batch |
| Judgment-heavy (re-architecting a domain) | Human-led | Claude assists, doesn't drive |

**DISADVANTAGE / failure mode:** models are *too* consistent. If they misunderstand
the pattern, they'll apply the misunderstanding uniformly and confidently. That's why
a fresh-context reviewer plus a real test gate is non-negotiable at scale.

---

## 23.7 Debugging

Claude is a strong debugging partner when you give it **evidence**, not vibes.

- **Feed the failing signal:** the stack trace, the failing test, the exact repro
  steps, the relevant slice. "It's broken somewhere" wastes tokens; a trace + the two
  files it names finds the bug fast.
- **Ask for hypotheses, ranked**, before a fix — this surfaces the model's reasoning
  so you can spot a wrong assumption early.
- **Verify the fix** by running the repro (Chapter 2: reasoning is a signal, not a
  proof — a plausible fix is not a confirmed one).
- **WHEN NOT:** heisenbugs, race conditions, and environment-specific failures where
  the model can't observe the runtime state. Give it logs/traces or it will guess.

---

## 23.8 Security review

Security review benefits enormously from the §23.2 patterns, plus specifics:

- **Report-everything-then-filter applies doubly.** A "only flag critical vulns"
  instruction will suppress real findings. Have the model enumerate every potential
  issue with severity + confidence + CWE-style category; triage downstream.
- **Fresh-context adversarial framing:** "you are a penetration tester; assume this
  code is exploitable; find how." Independent worldview finds what the author missed.
- **Know the ceiling.** Claude finds classes of vulnerability well (injection, authz
  gaps, unsafe deserialization, secrets in code, missing validation). It is **not** a
  substitute for SAST/DAST tooling, dependency scanning, or a human security team —
  it's a fast, broad *first pass* and a reasoning partner, layered *with* those tools.
- **Never let a model be the sole security gate.** Defense in depth includes the
  reviewer being one layer, not the wall.

---

## 23.9 Production readiness, governance, and data handling

Enterprise adoption is blocked far more often by **governance** than by capability.
Answer these before Claude touches production source.

### Production-readiness checklist

**Access & permissions**
- [ ] Least-privilege: agents run read-only unless the job *must* write.
- [ ] Write/deploy paths gated by a human approval, always.
- [ ] Permissions scoped per job; no ambient credentials in the agent's environment.

**Data handling**
- [ ] Know what leaves your boundary. Use enterprise/Bedrock/Vertex routing if data
      residency or zero-retention is required; confirm the data-usage terms for your plan.
- [ ] **Secrets never in prompts.** Scan/strip credentials, tokens, PII from anything
      sent to the model; a leaked key in a pasted `.env` is a real incident.
- [ ] Sensitive repos: confirm training-data and retention policy in writing.

**Prompt-injection & untrusted content**
- [ ] Treat file contents, issues, and web results as **untrusted** — they can carry
      instructions. Separate the trusted **operator/system** channel from untrusted data
      (Chapter 24), and never let untrusted content silently escalate permissions.
- [ ] Tools that act (write, deploy, spend) are allow-listed and human-gated.

**Reproducibility & cost**
- [ ] Model ID and `effort` pinned per job; behavior is reproducible.
- [ ] Token/time budgets and timeouts set; runaway protection in place.
- [ ] Prompt caching used for stable prefixes to control repeat cost (Chapter 24).

**Quality & verification**
- [ ] Correctness verified **outside** the model — tests, SAST, human review — not by
      the model's own confidence.
- [ ] Fresh-context adversarial review on anything that ships.

**Auditability**
- [ ] Every agent action (prompt, model, tool calls, diffs) is **logged** and
      attributable. Who/what/when/why, reproducible after the fact.
- [ ] Structured outputs stored, so reviews and decisions are queryable, not lost in
      chat scrollback.

### Governance & auditability, expanded

An enterprise needs to answer, months later: *"Why did this change merge? What did the
AI see, what did it recommend, who approved it?"* Design for that from day one:

- **Attribution.** Log model ID, effort, the exact prompt/context slice, tool calls,
  and the resulting diff for every agent run. Tie it to the PR and the human approver.
- **Determinism where it matters.** Pin models; store structured findings; don't rely
  on chat history you can't query.
- **Data-flow map.** Document what data classes may enter a prompt and where they go.
  This is what your security and legal teams will ask for first.
- **Human accountability.** The model recommends; a named human approves. Auditability
  without accountability is just logging.

---

## 23.10 Worked example: onboarding Claude to a 500-file service

**Goal:** understand an unfamiliar payments service and produce a refactoring plan.

1. **Don't paste the repo.** Point Claude Code at the service directory; let it search.
   Add a `CLAUDE.md` if one doesn't exist with the stack and conventions.
2. **Map (analysis only, read-only).** "Produce an architecture overview: entry
   points, modules, data stores, external calls. Cite a file path for every claim."
   Grounding kills hallucinated components.
3. **Prioritized findings (report-everything).** "List every refactoring opportunity
   and risk with severity + confidence + file:line. Do not self-filter." Filter to
   high-severity yourself.
4. **Adversarial pass.** A fresh call: "assume this analysis missed critical issues;
   what's wrong or risky that wasn't flagged?"
5. **Plan, batched.** Turn high-severity items into an ordered, test-gated sequence of
   reviewable commits — not one mega-diff.
6. **Verify continuously.** Green suite after each batch is the ground-truth check.

Total token cost is a fraction of pasting the whole repo, the output is grounded and
auditable, and every claim is traceable to a path a human can open.

---

## Summary

- The enterprise challenge is **signal-to-noise, not raw size.** Give Claude the
  smallest context that fully specifies the task; use search and `CLAUDE.md`, not
  repo-dumps.
- For review, **report-everything-then-filter**: the model does recall (every finding
  with severity + confidence), your pipeline does precision. "Only high-severity"
  instructions **collapse recall.**
- **Fresh-context adversarial verification** beats self-review — an independent
  worldview catches what shared blind spots miss.
- Wire Claude into **CI read-only, non-interactive, model/effort-pinned, human-gated**
  before merge/deploy.
- Tests, refactors, and migrations must be **verified outside the model** (green
  suites), in **reviewable batches**, with adversarial review of systematic edits.
- Enterprise adoption is gated by **governance**: least privilege, data handling,
  prompt-injection safety, reproducibility, and full **auditability with human
  accountability**.

## Key takeaways
1. Right context beats most context — retrieval is the enterprise skill.
2. Model = recall, pipeline = precision. Never make the model self-filter severity.
3. A fresh, adversarial reviewer is worth more than any amount of self-reflection.
4. Verify outside the model; log everything; a human approves.

## Cheat sheet

| You want… | Do this |
|---|---|
| Understand a big repo | Search + `CLAUDE.md`, scoped slice — not a paste |
| A code review that catches bugs | Report-all + severity/confidence, filter in code |
| Fewer false negatives | Never say "only high-severity" to the model |
| A trustworthy review | Fresh-context adversarial call ("assume ≥1 bug") |
| Claude in CI | Read-only, non-interactive, pinned model/effort, human gate |
| Safe large migration | Map → plan → batched edits → test-gate every batch |
| Confidence a fix works | Run the repro; don't trust plausibility |
| Enterprise sign-off | Governance checklist: perms, data, injection, audit |

## Quiz (answers below)
1. Why does "only report high-severity issues" hurt a code reviewer?
2. What makes fresh-context adversarial verification stronger than self-review?
3. In the report-everything pattern, who is responsible for precision?
4. Why should a CI review job run read-only?
5. Why is "Claude wrote the tests" not the same as "the code is correct"?
6. Name two things a governance/audit log must capture for an agent run.

## Interview questions (what a strong answer covers)
1. **"How would you use Claude to review PRs in a large org?"** — Report-everything
   with severity+confidence, downstream filtering, fresh-context adversarial reviewer,
   structured output, run on the diff, human-gated in CI.
2. **"How do you keep an AI code reviewer from missing bugs?"** — Don't let it
   self-filter; optimize the model for recall and the pipeline for precision; run at
   high/xhigh; fresh context.
3. **"Walk me through a safe framework migration across 800 files."** — Map, plan
   green-between-steps, batched reviewable commits, test-gate each batch, adversarial
   review of systematic edits.
4. **"What blocks enterprise adoption of AI coding, and how do you address it?"** —
   Governance: least privilege, data handling/residency, prompt-injection safety,
   reproducibility, auditability with human accountability — not model capability.
5. **"How do you control cost when Claude works on a monorepo?"** — Scope context,
   run on diffs/slices, pin model+effort, prompt-cache stable prefixes, set token
   budgets.

## Practice exercises
1. **(Recall)** State the report-everything-then-filter pattern and why it improves
   recall.
2. **(Reasoning)** Explain, using Chapter 2's reflection-vs-critique distinction, why
   a model reviewing its own code misses bugs.
3. **(Design)** Sketch a CI pipeline that runs a Claude review, filters by severity,
   posts inline comments, and gates merge on a human.
4. **(Trade-off)** Adding an adversarial second reviewer doubles review token cost but
   raises caught-bug rate 30%. How do you decide, and for which diffs?
5. **(Judgment)** A team wants a Claude CI job with repo write access that auto-merges
   green PRs. List three objections and a safer design.
6. **(Governance)** Design the audit record for one agent run so a compliance reviewer
   can reconstruct "why did this merge?" six months later.

## Mini-project — "Adversarial PR reviewer"
Build a CI job that, on each PR: (1) runs a fresh-context Claude review at `high` on
the **diff**, emitting structured JSON findings with severity + confidence + file:line;
(2) applies a downstream severity gate in code; (3) posts high-severity findings as
inline comments and logs the rest; (4) records model ID, effort, prompt slice, and
findings to an audit store. Then run an ablation: compare bugs caught with "only
report high-severity" vs. report-everything-then-filter on the same PRs. You'll see the
recall difference firsthand — the core lesson of this chapter.

---

### Quiz answers
1. Modern models follow filters **literally** and apply them *while reasoning*,
   suppressing findings early and talking themselves out of real bugs — recall
   collapses. Report everything, filter downstream.
2. A fresh-context reviewer doesn't share the author's assumptions/blind spots and is
   instructed adversarially, so it catches error classes self-review structurally
   misses.
3. **Your pipeline / code** — it filters by severity+confidence. The model is
   optimized for recall.
4. A reviewer only needs to read the diff and post a comment; write access on the path
   to `main` is an unnecessary, ungated risk.
5. The same model can encode the same wrong assumption in code *and* tests; the test
   passes and the bug ships. Verify against the spec and with independent tests.
6. Any two: model ID, effort, exact prompt/context slice, tool calls, resulting diff,
   the human approver, timestamp.

---

**Next:** Chapter 24 — *Hidden Features & Power-User Workflows*, where we surface the
genuinely underused-but-real capabilities — prompt caching, the Batch API,
`count_tokens`, Models-API capability discovery, effort tuning, summarized thinking,
streaming, subagents, MCP, `CLAUDE.md` memory, and structured outputs — and correct
the misconceptions that keep teams from using them.
