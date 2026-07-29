# Chapter 30 — Mastery: Cheat Sheets, Decision Trees, Capstone & Interview Bank

> **Part XIII — Chapter 30 of 30**

---

## How to use this chapter

This is the synthesis. It doesn't teach new mechanics — it compresses the whole book
into the artifacts you'll actually reach for at a whiteboard, in a design review, or
in an interview: **master cheat sheets, decision trees, a tool-selection guide,
best-practice and anti-pattern lists, an expert interview bank with answer notes, a
capstone brief that combines everything, and a note on staying current.** Read it once
end-to-end; then keep it open as a reference.

Everything below reflects the platform as of **early 2026** — model IDs, prices, and
API shapes change, so treat the specifics as a snapshot and confirm against the live
model catalog and `GET /v1/models` before building billing or capacity assumptions.

---

## 30.1 Master cheat sheet — the model family

| Model | ID | Context | Max out | In $/1M | Out $/1M | Reach for it when |
|---|---|---|---|---|---|---|
| Fable 5 | `claude-fable-5` | 1M | 128K | $10 | $50 | Hardest reasoning, longest-horizon autonomy |
| Opus 4.8 | `claude-opus-4-8` | 1M | 128K | $5 | $25 | Flagship agentic/coding/knowledge work |
| Sonnet 5 | `claude-sonnet-5` | 1M | 128K | $3* | $15* | The balanced default for most traffic |
| Haiku 4.5 | `claude-haiku-4-5` | 200K | 64K | $1 | $5 | High-volume, simple, latency-sensitive |

\* Sonnet 5 intro pricing ($2/$10) ran through 2026-08-31; confirm current rates.

**The three levers on every request:** model tier · thinking/effort · context. Almost
every technique in this book is a smarter way to pull one of them.

**Effort dial:** `low` → `medium` → `high` → `xhigh` → `max`. Default `high`; `xhigh`
for hard coding/agentic; `max` sparingly (diminishing, sometimes negative returns);
`low` for subagents and high-volume paths. Fixed `budget_tokens` is **deprecated** —
use adaptive thinking + `effort`.

**API essentials:** one endpoint `POST /v1/messages`; order **tools → system →
messages** (stable-first, for caching); structured outputs via `output_config.format`;
stream large outputs; `count_tokens` for real counts (never `tiktoken`); Models API
for live capabilities; prompt caching = prefix match.

---

## 30.2 Decision tree — which model?

```mermaid
flowchart TD
    A[New task] --> B{Simple & high-volume?<br/>classify/extract/route}
    B -- yes --> H[Haiku 4.5 · low effort]
    B -- no --> C{Does Sonnet pass<br/>in evaluation?}
    C -- yes --> S[Sonnet 5 — default]
    C -- no --> D{Long-horizon, autonomous,<br/>or hardest reasoning?}
    D -- no --> O[Opus 4.8]
    D -- yes --> F[Fable 5 — only if<br/>value justifies price]
```

**The professional default is not "use the best model."** Start at the cheapest tier
that plausibly works, measure, escalate on evidence. Model choice is a **per-route**
decision, not per-app — one product routinely uses Haiku, Sonnet, and Opus in the same
pipeline.

---

## 30.3 Decision tree — agent vs. workflow vs. single call

```mermaid
flowchart TD
    A[Task] --> B{One model call<br/>enough?}
    B -- yes --> S[Single call<br/>+ structured output]
    B -- no --> C{Steps known &<br/>fixed in advance?}
    C -- yes --> W[Workflow<br/>deterministic pipeline you code]
    C -- no --> D{Model must decide<br/>next step from results?}
    D -- yes --> E{Subtasks independent,<br/>or need context isolation,<br/>or per-role tiers?}
    E -- no --> AG[Single agent<br/>tool-use loop]
    E -- yes --> M[Multi-agent<br/>orchestrator + specialists]
```

**Bias toward the left.** Every step rightward adds tokens, latency, and failure
surface. A deterministic workflow you can code is more reliable and cheaper than an
agent; a single agent is simpler than a fleet. Escalate only when the task genuinely
demands the model's autonomy (workflow→agent) or independence/isolation
(agent→multi-agent).

**Four ways to build the agent loop:** manual loop (full control, most code) · Tool
Runner (`client.beta.messages.tool_runner`, runs the loop over your tools) · Managed
Agents (Anthropic hosts loop + sandbox; Agent→Session→Environment) · Claude Agent SDK
(Claude Code as a library). Pick by how much of the loop you want to own.

---

## 30.4 Decision tree — RAG vs. long context

```mermaid
flowchart TD
    A[Need external knowledge] --> B{Corpus fits comfortably<br/>in context & is stable?}
    B -- yes --> C{Reused across<br/>many requests?}
    C -- yes --> LC[Long context + prompt caching]
    C -- no --> LC2[Long context, one-shot]
    B -- no --> D{Large/changing/<br/>must cite sources?}
    D -- yes --> R[RAG — retrieve top-k, cite]
    D -- no --> H[Hybrid: retrieve then<br/>fill remaining context]
```

Rules of thumb: a **big context window is capacity, not an instruction to fill it** —
beyond a point, extra context *hurts* (lost-in-the-middle). Use **long context +
caching** for a stable corpus reused often; **RAG** for large, changing, or
citation-requiring corpora; **hybrid** when you want retrieval's precision with some
context's recall.

---

## 30.5 Decision tree — reduce cost

```mermaid
flowchart TD
    A[Cost too high] --> B{Right tier per route?}
    B -- no --> B1[Downshift: Haiku/Sonnet<br/>where quality allows]
    B -- yes --> C{Effort right-sized?}
    C -- no --> C1[Lower effort on easy/<br/>high-volume routes]
    C -- yes --> D{Stable prompt prefix<br/>reused?}
    D -- yes --> D1[Prompt caching:<br/>tools→system→docs first]
    D -- no --> E{Context bloated?}
    E -- yes --> E1[Trim/retrieve/compact;<br/>send only what's needed]
    E -- no --> F{Output large/repetitive?}
    F -- yes --> F1[Batch API · tighter max_tokens ·<br/>structured output]
```

Highest-leverage cost moves, in order: **right tier per route → right effort → prompt
caching → trim context → batch/tighten output.** Output+thinking tokens cost ~5× input
and dominate most bills; that's where effort and tier hit hardest.

---

## 30.6 Tool-selection guide

| You need to… | Use | Notes |
|---|---|---|
| Let the model call your functions | **Tool use** (Ch. 11) | Define tools first; loop on `tool_use` stop reason |
| Run the agent loop for you | **Tool Runner** | SDK executes tools; you supply implementations |
| A server-hosted agent + sandbox | **Managed Agents** | Agent→Session→Environment; Anthropic hosts the loop |
| Embed Claude Code as a library | **Claude Agent SDK** | Full agentic harness in your app |
| Connect external tools/data portably | **MCP** | Open protocol; host/client/server; tools/resources/prompts; stdio & Streamable HTTP |
| Package reusable expertise | **Skills** | Folder + `SKILL.md` (frontmatter + instructions); loaded on demand |
| Guaranteed JSON shape | **Structured outputs** | `output_config.format` |
| Correctness on hard output | **Adversarial verification** | Fresh-context, skeptical, separate call |
| Cheaper repeated prefixes | **Prompt caching** | Prefix match; stable content first |
| Accurate token counts | **`count_tokens`** | Same model ID; never `tiktoken` |
| High-volume async jobs | **Batch API** | Lower price, higher latency |

---

## 30.7 Best practices

1. **Choose the model per route, cheapest-that-works, measured.** Not per app, not by
   reflex.
2. **Front-load the full goal** in one clear turn — vague, drip-fed requirements waste
   thinking and produce worse plans.
3. **Tune effort per route and measure the quality it buys.** More is not always
   better (non-monotonic).
4. **Order prompts tools → system → messages** so stable content caches.
5. **Verify important outputs externally** — fresh-context adversarial critique plus
   real checks (tests, tools, ground truth). Self-reflection has a ceiling.
6. **Engineer context, don't fill it.** The right information beats the most.
7. **Bias toward the simplest architecture** that works: single call < workflow <
   single agent < multi-agent.
8. **Bound every loop** — agent spawns, fan-out depth, verify→revise cycles.
9. **Query capabilities at runtime** via the Models API; never hard-code specs.
10. **Structure outputs** you'll parse; stream outputs that are large.

## 30.8 Anti-patterns

1. **"Use the best model everywhere."** 5–10× the bill for no usable quality gain.
2. **`effort: max` globally.** Triples output cost; causes overthinking on easy tasks.
3. **Setting `budget_tokens`.** Deprecated/rejected on new models — use adaptive
   thinking.
4. **Filling the 1M window because it's there.** Lost-in-the-middle; you pay for noise.
5. **Trusting "it thought hard" as proof.** Reasoning is a signal, not correctness.
6. **Self-review instead of external critique** when correctness matters. Shared
   context, shared blind spots.
7. **Multi-agent for sequential single-skill tasks.** Coordination cost buys nothing.
8. **Unbounded fan-out / verify loops.** Surprise bill, rate-limit failures.
9. **`tiktoken` for Claude.** Wrong tokenizer, undercounts.
10. **Reporting every raw finding.** Alert fatigue mutes the tool; filter first.
11. **Hallucinating docs.** Confidently wrong is worse than absent.
12. **Volatile content early in the prompt.** Breaks prompt caching.

---

## 30.9 Expert interview bank

**Fundamentals & models**

1. *What does a Claude model fundamentally compute, and why does that explain
   hallucination?* — Next-token probability distribution; optimizes plausibility, no
   ground-truth check, so fluent ≠ true.
2. *How do you choose a model?* — Per-route; cheapest-that-works; measure; escalate on
   evidence; the four questions (volume/simplicity, Sonnet-sufficiency,
   long-horizon/hardness, value vs. price).
3. *Context window vs. max output?* — Two separate limits; input+output share the
   window; output capped separately; large output needs streaming.
4. *Why not always use the biggest model / max effort?* — Cost scales ~5–10×; latency;
   overthinking; diminishing returns; no usable gain on easy tasks.

**Reasoning & correctness**

5. *What does "reasoning" mean mechanically?* — Intermediate tokens = more compute
   before committing; scratchpad; not a logic engine; signal not proof.
6. *Self-reflection vs. external critique — when do you need the second?* — Reflection
   shares the original's context/blind spots; external fresh-context adversarial
   critique catches what it misses; use it when correctness matters.
7. *How do you build a system that produces correct, not just plausible, output?* —
   Plan/execute, then external adversarial verification plus non-model checks (tests,
   tools, ground truth).

**Context & retrieval**

8. *RAG vs. long context?* — Long context + caching for stable, reused, fits-in-window
   corpora; RAG for large/changing/must-cite; hybrid otherwise. Bigger window ≠ fill it.
9. *What is context rot / lost-in-the-middle, and how do you fight it?* — Attention
   degrades over huge windows; put the right (not the most) content in; retrieve,
   trim, compact.

**Agents & multi-agent**

10. *Workflow vs. agent vs. multi-agent?* — Fixed steps → workflow; model decides next
    step → agent; independent subtasks / context isolation / per-role tiers →
    multi-agent. Bias simplest.
11. *The four ways to build an agent loop?* — Manual loop, Tool Runner, Managed Agents,
    Claude Agent SDK; pick by how much of the loop you own.
12. *When does multi-agent beat a single agent, and how does it fail?* — Wins on
    independence/isolation/per-role tiers; fails via over-decomposition, context
    leakage, coordination cost, runaway fan-out.
13. *How do you keep a verifier from rubber-stamping?* — Fresh context, outputs only,
    adversarial framing, independent/stronger tier.

**Platform & cost**

14. *Walk through a `/v1/messages` call.* — Single endpoint; tools→system→messages;
    token generation; `stop_reason`; tool-use loop.
15. *How do you cut inference cost without hurting quality?* — Right tier per route,
    right effort, prompt caching, trim context, batch/tighten output; measure.
16. *What is MCP and why use it?* — Open protocol; host/client/server; tools/resources/
    prompts; stdio & Streamable HTTP; portable tool/data integration.
17. *What is a Skill and when does it beat a big system prompt?* — Folder + `SKILL.md`,
    loaded on demand; keeps context lean; reusable, versioned expertise.
18. *How do you get a model's real capabilities in code?* — Models API
    (`GET /v1/models/{id}`): `max_input_tokens`, `max_tokens`, `capabilities`. Never
    hard-code.

---

## 30.10 Capstone project — "Autonomous Engineering Assistant"

Combine everything from the book into one system. Given a GitHub issue, it should
research, plan, implement, review, and document a change — end to end, under a budget.

**Brief.** Build a service that, given an issue URL and a repo, produces a reviewed,
documented pull request draft.

**Requirements (each maps to a chapter):**

1. **Front door router** (Ch. 1, 12): classify the issue; trivial issues take a
   single-agent path, complex ones the multi-agent path. Justify the model tier chosen.
2. **Orchestrator + specialists** (Ch. 28): research → plan → implement, fanned out
   where subtasks are independent, each at a right-sized tier and effort.
3. **Tool use / MCP** (Ch. 11): give agents real tools — repo read, code execution,
   web search — via the tool loop or an MCP server.
4. **Adversarial review pipeline** (Ch. 29): review the generated diff across
   correctness/security/performance; report-everything-then-filter; fail on confirmed
   blocking findings.
5. **Auto-documentation** (Ch. 29): generate accurate reference docs for changed code;
   never invent behavior; verify.
6. **Context engineering** (Ch. 7, 20): retrieve only the relevant code; don't dump the
   repo. Use caching for the shared repo prefix.
7. **Cost controls** (Ch. 22, 28): hard agent cap, per-role tiers/effort, one fan-out
   level, bounded revision loops. Emit a per-run token/cost report.
8. **Verification, not vibes** (Ch. 2): run the repo's tests; treat a green suite plus
   a passed adversarial review — not the model's confidence — as the done signal.

**Deliverables:** the running system; a token/cost breakdown per stage with the
multi-agent-vs-single-agent multiplier measured; and a one-page write-up of every
architecture decision and its trade-off.

**Stretch goals:** stream progress to a UI; resume from the last completed stage on
failure; add a self-improving eval harness that scores each PR draft and tunes routing
thresholds over time.

This capstone is deliberately the union of Chapters 28 and 29 plus the fundamentals —
if you can build it and explain every trade-off, you've mastered the material.

---

## 30.11 Where to go next / staying current

The platform moves fast; skills age faster than principles. Keep the **principles**
(the three levers, verify-don't-trust, simplest-architecture-that-works, per-route
model choice) and re-verify the **specifics** on a cadence:

- **Query, don't remember.** Use the **Models API** for current model IDs, context
  windows, and capabilities before you build assumptions on them. Prices and IDs in
  this book are an early-2026 snapshot.
- **Read the changelog and docs** for API changes — new effort levels, structured-output
  formats, caching rules, agent tooling. The `budget_tokens` deprecation is a reminder
  that even core parameters change.
- **Keep an eval harness.** The only durable way to know a new model or setting is
  better *for your task* is to measure it. Build the harness once; rerun it on every
  model release and route change.
- **Practice the decision trees** until they're reflexes. Interviews and design reviews
  reward the engineer who can say *why* a choice is right, not just *what* it is.
- **Build things.** The projects in Part XII are starting points — extend them, break
  them, measure them. Mastery is the residue of shipped systems, not read chapters.

---

## Master cheat sheet — one page to keep

| Question | Answer |
|---|---|
| Which model? | Cheapest-that-works per route; measure; escalate on evidence |
| How hard should it think? | `high` default; `xhigh` hard coding/agentic; `low` high-volume; `max` rarely |
| Single call, workflow, agent, or fleet? | Simplest that works; escalate only on real need |
| RAG or long context? | Stable+reused → context+cache; large/changing/cite → RAG |
| How to cut cost? | Tier → effort → caching → trim context → batch output |
| How to be correct? | External adversarial verification + real tests/tools |
| How to size context? | The right info, not the most; retrieve/trim/compact |
| How to bound risk? | Cap spawns, fan-out depth, verify loops; runtime capability checks |
| How to count tokens? | `count_tokens`, same model ID — never `tiktoken` |
| Prompt order? | tools → system → messages (stable first, for caching) |

---

## Afterword

You began this book with a single sentence — *Claude predicts the next token* — and
you end it able to design multi-agent systems, review pipelines, and cost-bounded
autonomous assistants on that foundation. The distance between those two points is not
made of API trivia; API trivia changes, and this book's specifics will date. What
lasts is the way of thinking: treat every request as three levers, prefer the simplest
architecture that works, spend compute where the problem is genuinely hard, and never
let "it sounded confident" stand in for "we checked." Those habits will outlive every
model ID in these pages.

Plausible is not true. Effort is not correctness. Bigger is not better. Hold those
three, keep measuring, keep building — and the next model, whatever it's called, will
be a tool you already know how to wield.

*— The end.*
