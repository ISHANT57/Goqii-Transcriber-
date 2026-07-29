# Chapter 7 — Context Engineering, Prompt Chaining & Large-Project Prompting

> **Part II — Prompt & Context Engineering · Chapter 7 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Treat **context engineering** as a discipline in its own right — deciding what
   information belongs in the window, in what order, and in what form — rather than
   dumping "everything you have" at the model.
2. Decide, with a repeatable heuristic, when to solve a task with a **single prompt**
   and when to **chain** several calls, and design the state that flows between steps.
3. Apply concrete strategies for prompting over **large codebases and large projects**
   that exceed — or would waste — a single context window.
4. Use **prompt caching** to reuse stable context cheaply, tying it back to the
   `tools → system → messages` ordering and the prefix-match rule from Chapter 1.
5. Manage **long-running conversations** so quality and cost don't quietly degrade as
   history grows.

## Prerequisites
- Chapter 1 (the three levers: model, thinking/effort, context; the `tools → system →
  messages` ordering).
- Chapter 3 (context windows, "lost in the middle," and memory concepts).
- Chapter 6 (Chain-of-Thought / Tree-of-Thought reasoning patterns).

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P7.1** — Take a task that currently fails as one giant prompt and refactor it into
  a three-step chain; measure quality, tokens, and latency before and after.
- **P7.2** — Instrument a codebase-Q&A pipeline that retrieves only the relevant files
  into context, and compare its answer quality and cost against a "paste the whole
  repo" baseline.

## Exercises
Six, from recall to a full chain-design decision.

## Common mistakes this chapter inoculates against
- Equating "more context" with "better answers" — and paying to bury the signal.
- Writing one monster prompt that tries to do six things, then debugging a black box.
- Chaining when a single call would do (paying latency and tokens for nothing).
- Putting volatile content *before* stable content and destroying your cache hit rate.
- Letting a conversation grow unbounded until it's slow, expensive, and forgetful.

---

## 7.1 Context engineering: the right information, not the most

Chapter 1 named **context** as one of the three levers on every request. This chapter
turns that lever into a craft. The single sentence to internalize:

> **Context engineering is the discipline of getting the *right* information — in the
> right form, in the right order — into the model's window, and keeping everything else
> out.**

Notice what that sentence does *not* say. It does not say "the most information." A
frontier model with a 1M-token window can *hold* a small library, but the ability to
hold tokens is not the ability to use them well. Two forces work against naïve
context-stuffing:

- **You pay for every token, every request.** Context is input tokens, and input
  tokens are billed on every single call. A 200K-token system prompt you send 100,000
  times a day is a budget decision, not a convenience.
- **Attention degrades with irrelevant volume.** As Chapter 3 established, models
  exhibit "lost in the middle" behaviour: a fact buried in the centre of a huge, noisy
  context is attended to less reliably than the same fact in a tight, curated one.
  Adding irrelevant tokens doesn't just cost money — it can *lower* accuracy. This is
  sometimes called "context rot."

So context engineering is a **subtractive** discipline as much as an additive one. The
question is never "what could I include?" It is "what is the minimum the model needs to
get this right, and how do I arrange it so the important parts are salient?"

### The four questions of context engineering

Before assembling any prompt of non-trivial size, ask:

1. **Necessity** — Does the model actually need this to answer? If it can answer
   without it, it's noise.
2. **Form** — Is this in the most token-efficient, least-ambiguous representation?
   (A summarized table often beats ten raw log files.)
3. **Position** — Stable, reusable content first (for caching); the most
   decision-critical content where the model attends best (near the instructions and
   the end).
4. **Provenance** — Is this trustworthy and current? Stale or contradictory context is
   worse than none; the model can't tell which of two conflicting facts to believe.

| Anti-pattern | Why it hurts | The context-engineered fix |
|---|---|---|
| Paste the entire repo/manual "just in case" | Cost on every call; buries the signal; "lost in the middle" | Retrieve/curate only the relevant slices (§7.4) |
| Dump raw logs/JSON blobs | Token-inefficient; noisy | Pre-summarize or extract the fields that matter |
| Restate the same instructions each turn | Wastes tokens; drifts out of sync | Put durable instructions once in `system`; cache them |
| Append every tool result forever | Context grows unbounded; slows and degrades | Compact/summarize old results (§7.6) |

---

## 7.2 Single prompt vs. prompt chaining

A **single-prompt** solution asks the model to do the whole job in one call. **Prompt
chaining** decomposes the job into a sequence of calls, where each call has a focused
task and the output of one becomes (part of) the input to the next.

```mermaid
flowchart LR
    subgraph Single["Single prompt"]
      I1[All inputs +<br/>do-everything instruction] --> M1[One model call] --> O1[Final output]
    end
    subgraph Chain["Prompt chain"]
      I2[Inputs] --> S1[Step 1<br/>Extract/plan]
      S1 --> S2[Step 2<br/>Transform]
      S2 --> S3[Step 3<br/>Draft]
      S3 --> S4[Step 4<br/>Verify/format]
      S4 --> O2[Final output]
    end
```

### WHY chaining exists

Each call in a chain is **shorter, more focused, and independently inspectable.** That
buys you four things a monolithic prompt can't easily give:

- **Reliability.** A step that does one thing is easier for the model to get right and
  easier for you to prompt precisely.
- **Debuggability.** When output is wrong, you can see *which step* failed and read its
  intermediate output — instead of staring at a black box.
- **Targeted resources.** You can run the cheap extraction step on Haiku and only the
  hard reasoning step on Opus; you can set high `effort` only where it's needed.
- **Control flow.** Your code sits between steps, so you can branch, retry, validate,
  loop, or call tools based on an intermediate result.

### HOW to pass state between steps

The output of step *N* becomes input to step *N+1*. The engineering discipline is to
**make the hand-off explicit and structured**, not to pipe raw prose:

- Have each step emit a **structured result** (JSON via `output_config.format`,
  Chapter 8/10) so the next step consumes fields, not free text you must re-parse.
- Pass **only what the next step needs** — re-apply the four questions of §7.1 at every
  hand-off. Don't drag the whole history forward by reflex.
- Keep a small **state object** in your orchestration code (a dict/record) that
  accumulates the durable facts; inject the relevant slice into each step.

### WHEN to chain vs. stay single

| Prefer a single prompt when… | Prefer a chain when… |
|---|---|
| The task is one coherent operation | The task has distinct phases (extract → reason → format) |
| Latency is critical (one round-trip) | You need to inspect/validate intermediate results |
| The whole thing fits comfortably and cleanly in context | Different phases want different models/effort |
| Output quality is already good as one call | A monolithic prompt is unreliable or hard to debug |
| Steps are tightly interdependent (hard to cut cleanly) | Steps are separable and you want branching/retry |

### WHEN NOT to chain

Chaining is not free virtue. Don't reach for it when:

- The task genuinely is atomic — you're just adding round-trips and latency.
- You'd be splitting at a seam the model reasons across better *in one shot* (some
  multi-step reasoning is stronger as a single Chain-of-Thought call, Chapter 6, than
  as forcibly separated calls).
- The added orchestration complexity outweighs the reliability gain.

### Trade-offs at a glance

| Dimension | Single prompt | Prompt chain |
|---|---|---|
| **Advantages** | Low latency (1 round-trip); simple; model reasons holistically | Reliable, debuggable, per-step model/effort tuning, branchable |
| **Disadvantages** | Black box on failure; one model/effort for all; can overload | More round-trips → more latency; orchestration code; state plumbing |
| **Token cost** | Often fewer total tokens (context sent once) | Can be more (context re-sent per step) — but caching + smaller models offset it |
| **Latency** | Best case | Sum of steps (unless parallelized) |

> **Rule of thumb:** *Start with the simplest thing that could work — usually a single
> well-structured prompt. Chain when a single prompt proves unreliable, unobservable,
> or forces one model/effort onto phases with different needs.*

---

## 7.3 Worked example: an incident post-mortem generator

Suppose you must turn a pile of raw incident artifacts (alert logs, a chat transcript,
a deploy history) into a structured post-mortem document. A naïve single prompt —
"here are 40K tokens of logs and chat; write a post-mortem" — tends to hallucinate a
timeline, miss the real root cause, and format inconsistently.

Refactored as a chain:

```mermaid
flowchart LR
    A[Raw artifacts:<br/>logs, chat, deploys] --> B[Step 1 · Haiku, low effort<br/>Extract timeline events → JSON]
    B --> C[Step 2 · Opus, high effort<br/>Reason: root cause + contributing factors]
    C --> D[Step 3 · Sonnet, medium<br/>Draft post-mortem from facts]
    D --> E[Step 4 · Sonnet, adversarial<br/>Verify claims against Step 1 timeline]
    E --> F[Final post-mortem]
```

- **Step 1 (extract, Haiku/low):** convert noisy artifacts into a clean, ordered JSON
  timeline. Cheap model, mechanical task, structured output. This is *context
  compression* — the 40K tokens of raw logs become 2K tokens of structured facts.
- **Step 2 (reason, Opus/high):** given only the clean timeline, identify root cause
  and contributing factors. Now the expensive model reasons over signal, not noise.
- **Step 3 (draft, Sonnet/medium):** write the document from the extracted facts and
  the root-cause analysis — not from the raw logs.
- **Step 4 (verify, Sonnet/adversarial):** an independent call checks every factual
  claim in the draft against the Step 1 timeline (external critique, Chapter 2). Flag
  anything unsupported.

Each step is cheap where it can be, expensive only where it must be, and every
intermediate is inspectable. That is context engineering and chaining working together.

---

## 7.4 Prompting over large codebases and large projects

Large projects are the canonical case where "put it all in context" both breaks the
budget and *underperforms* a curated approach. Even with a 1M-token window, pasting a
500K-token monorepo on every question is slow, expensive, and dilutes attention.

### Strategy 1 — Retrieve, don't paste

Instead of the whole codebase, put **only the relevant files/slices** in context,
selected per query. This is retrieval (Chapter 20 goes deep). Mechanically:

- Index the project (by embeddings, by symbol/dependency graph, or by a cheap
  map-reduce summary pass) so you can fetch the handful of files a question touches.
- Give the model the retrieved slices plus a **map** of the wider structure (a file
  tree, a module summary) so it knows what exists beyond what it can see.

### Strategy 2 — Agentic exploration (let the model fetch)

Rather than pre-selecting context, give the model **tools** (read-file, grep, list-dir)
and let it pull what it needs on demand (this is how Claude Code works — Chapter 9).
The context stays small and *earned*: the model reads a file only when its own
reasoning says it should.

| | Retrieval (pre-select) | Agentic exploration (model fetches) |
|---|---|---|
| **Best for** | Q&A, RAG over a known corpus | Open-ended coding/refactor tasks |
| **Context size** | Bounded, curated up front | Grows only as the model chooses to read |
| **Latency/cost** | Predictable | Variable (extra tool round-trips) |
| **Risk** | Missing a needed file if retrieval misses it | Model wanders / reads too much |

### Strategy 3 — Hierarchical map-reduce

For "understand/summarize the whole thing" tasks that genuinely need every file:
**map** each file/module to a summary in parallel (cheap model), then **reduce** the
summaries into an answer (stronger model). You never hold the whole corpus at once;
you hold a layer of summaries. This is the large-document pattern applied to code.

### Strategy 4 — Persistent project context (a project brief)

Maintain a compact, hand-curated **project brief** — architecture, conventions, key
invariants, "here be dragons" — and inject it as stable context (cache it, §7.5). This
is what a `CLAUDE.md`-style file does for Claude Code: durable, high-value orientation
that saves the model from rediscovering the same facts every session.

> **The large-project mantra:** *the model should see a map of the whole and the detail
> of the part it's working on — never the full detail of everything at once.*

---

## 7.5 Prompt caching: reuse stable context cheaply

If you send the same large, stable prefix on many requests — a long system prompt, a
tool schema, a project brief, a big reference document — you shouldn't pay full price to
re-process it every time. **Prompt caching** lets the platform store the processed form
of a prefix and reuse it, so repeated requests that share that prefix are dramatically
cheaper and faster on the cached portion.

### The mechanism: prefix match

Caching works on a **prefix-match** basis. The platform caches from the *start* of your
request up to a cache breakpoint. On the next request, it reuses the cache **only for
the longest prefix that is byte-for-byte identical.** The moment the content diverges,
caching stops for the remainder.

This is exactly why the `tools → system → messages` ordering from Chapter 1 matters:

```mermaid
flowchart TB
    subgraph Req["One request, in prefix order"]
      T[tools<br/>most stable] --> S[system<br/>stable]
      S --> H[messages: old history<br/>semi-stable]
      H --> N[messages: newest turn<br/>volatile]
    end
    T -. cacheable prefix .-> S
    S -. cacheable prefix .-> H
    N -. changes every call → not cached .-> N
```

**The governing rule: stable content first so it can be cached; volatile content last.**
Put your unchanging tool definitions and system prompt at the front (they form a long,
identical prefix across requests and cache beautifully). Put the thing that changes
every call — the user's newest message — at the very end, where its volatility can't
invalidate the cache for everything before it.

### WHY, WHEN, and the costs

- **WHY:** a cached prefix is read at a large discount versus normal input tokens, and
  it's faster (no re-processing). For big, stable prefixes hit repeatedly, this is one
  of the highest-ROI optimizations available.
- **WHEN:** you reuse a substantial, identical prefix across many requests — a shared
  system prompt, tool schemas, a long document you'll ask many questions about, a
  multi-turn conversation (cache the growing-but-stable history).
- **WHEN NOT:** the prefix is small, or it changes every request (nothing to reuse), or
  traffic is so sparse the cache expires between hits.

**TOKEN COST / TRADE-OFFS:** writing to the cache typically costs a bit *more* than a
normal input token the first time; reads cost far *less*. So caching pays off when a
prefix is read many times relative to writes. Caches also **expire** after a period of
inactivity (a short TTL), so bursty or low-volume traffic may keep paying the write
premium without amortizing it. And the discipline it demands is real: **any change to
early content invalidates the cache for everything after it**, so you must keep stable
content genuinely stable and quarantine volatility to the end.

> **Design consequence:** structure prompts as *stable prefix → volatile suffix* on
> purpose. A single stray timestamp or per-user string near the top of an otherwise
> identical prompt can silently destroy your cache-hit rate and your savings.

---

## 7.6 Managing long conversations

A conversation is context that **grows without bound** unless you manage it. Every turn
appends the user message, the assistant reply, tool calls, and tool results. Left
alone, three problems compound:

1. **Cost** grows with history — you re-send (and pay for) the whole transcript every
   turn, even if caching softens the stable part.
2. **Latency** grows as the window fills.
3. **Quality** degrades: the window fills, early instructions drift far from the
   current turn, and "lost in the middle" kicks in.

Techniques to keep a long conversation healthy (several are expanded in Chapters 3
and 12):

- **Compaction / summarization.** Periodically replace a swath of old turns with a
  concise summary that preserves the durable facts (decisions made, state established)
  and drops the chatter. The conversation stays semantically complete but token-light.
- **Sliding window + pinned context.** Keep the last *N* turns verbatim, plus a small
  **pinned** block of always-relevant facts (the task goal, key constraints), and let
  older middle turns be summarized or dropped.
- **Externalize memory.** Push durable facts out to a store (a file, a database, a
  scratchpad the agent re-reads) instead of relying on them staying in-window. The
  window holds a *pointer* to memory, not all of memory (Chapter 3).
- **Cache the stable head.** The system prompt and early, settled history form a stable
  prefix — cache it so the recurring cost is mostly the fresh tail.

> **The through-line:** a long conversation is just context engineering over time. The
> same discipline — keep the *right* information salient, evict the rest, keep the
> stable part cacheable — applies whether the context grew from one giant paste or from
> two hundred turns.

---

## Summary

- **Context engineering** is getting the *right* information — right form, right order —
  into the window and keeping everything else out. More context is not better; it costs
  money and can *lower* accuracy via "lost in the middle."
- **Single prompt vs. chaining:** start single; chain when a task has separable phases,
  needs intermediate inspection, or wants different models/effort per phase. Pass
  **structured** state between steps and forward only what the next step needs.
- **Large projects:** show the model a *map of the whole and the detail of the part* —
  via retrieval, agentic tool-driven exploration, hierarchical map-reduce, or a curated
  persistent project brief. Never paste the full detail of everything.
- **Prompt caching** reuses a stable prefix cheaply via **prefix match.** Order content
  `tools → system → messages`: stable first (cacheable), volatile last. Any early change
  invalidates everything after it; caches also expire on inactivity.
- **Long conversations** are context engineering over time: compact/summarize old
  turns, keep a sliding window plus pinned facts, externalize durable memory, and cache
  the stable head.

## Key takeaways
1. Curate context; don't stuff it. The right slice beats the whole corpus.
2. Chain for reliability, observability, and per-phase tuning — not by reflex.
3. In large projects, give a map of the whole and detail of the part.
4. Structure every prompt as *stable prefix → volatile suffix* to win on caching.

## Cheat sheet

| Situation | Move |
|---|---|
| Tempted to paste the whole repo/manual | Retrieve/curate the relevant slice; give a map of the rest |
| Task has distinct phases | Chain; structured hand-off; cheap model on easy steps |
| Task is atomic / latency-critical | Single prompt; don't add round-trips |
| Same big prefix sent many times | Prompt caching; stable content first |
| Per-user/volatile data in the prompt | Push it to the **end**, after the cacheable prefix |
| Conversation getting long/slow | Compact old turns; sliding window + pinned facts; externalize memory |
| "Understand the whole codebase" | Hierarchical map-reduce (map files → reduce summaries) |
| Open-ended coding task over a big repo | Agentic exploration: give read/grep tools, let the model fetch |

## Quiz (answers below)
1. Why can adding *more* correct-but-irrelevant context *lower* answer quality?
2. Give two concrete situations where chaining beats a single prompt, and one where it
   doesn't.
3. What should flow between chain steps, and how should it be represented?
4. Explain the prefix-match rule and why it forces stable content to the front.
5. A per-user timestamp sits at the top of an otherwise identical 50K-token prompt.
   What happens to your cache-hit rate, and why?
6. Name three techniques for keeping a 200-turn conversation from degrading.

## Interview questions (what a strong answer covers)
1. **"What is context engineering and why isn't it just 'use the big window'?"** —
   Right info not most; cost per token per call; attention degradation / lost-in-the-
   middle; subtractive discipline; the four questions (necessity/form/position/
   provenance).
2. **"When would you break a task into a prompt chain instead of one call?"** —
   Separable phases; need to inspect/validate intermediates; per-phase model/effort;
   branching/retry. And when *not* to: atomic tasks, latency-critical, tightly coupled
   reasoning better done as one CoT call.
3. **"How would you let Claude answer questions over a million-line codebase?"** —
   Retrieval or agentic tool-driven exploration; map of the whole + detail of the part;
   map-reduce for whole-corpus summaries; a persistent project brief; don't paste
   everything.
4. **"Explain prompt caching and how prompt structure affects it."** — Prefix match;
   `tools → system → messages`; stable prefix cacheable, volatile suffix; early changes
   invalidate the rest; write premium vs. read discount; TTL/expiry.
5. **"A chat app gets slow and expensive after long sessions. What do you do?"** —
   Compaction/summarization, sliding window + pinned context, externalized memory,
   cache the stable head; explain the cost/latency/quality-degradation mechanism.

## Practice exercises
1. **(Recall)** State the four questions of context engineering and what each guards
   against.
2. **(Reasoning)** Explain, using "lost in the middle," why a curated 5K-token context
   can beat a 300K-token one on the same question.
3. **(Design)** Take "generate a weekly product-analytics report from raw event logs"
   and design a 3–4 step chain: name each step, its model/effort, and the structured
   state passed forward.
4. **(Caching)** You have a 30K-token tool schema + system prompt reused on every call,
   plus a per-request user query. Show the correct content ordering and mark what is
   cached vs. not.
5. **(Trade-off)** Chaining a task into 4 steps improves reliability but triples
   latency. When is that worth it, and what would change your decision?
6. **(Judgment)** A teammate proposes pasting the entire 900-file service into every
   coding request "so Claude has full context." Give two reasons this underperforms and
   propose a better architecture.

## Mini-project — "Repo Q&A: curated vs. everything"
Build two pipelines that answer natural-language questions about a mid-sized codebase:
1. **Baseline:** paste as much of the repo as fits into one prompt and ask.
2. **Context-engineered:** retrieve only the files relevant to each question (embeddings
   or a symbol/grep index), plus a file-tree map, and cache the stable system prompt +
   map.
Measure answer quality (against a small hand-graded eval set — foreshadowing Chapter
8), tokens per query, and latency. You should see the curated pipeline match or beat the
baseline at a fraction of the cost. Then add a compaction step so a multi-question
session doesn't grow unbounded.

---

### Quiz answers
1. Because attention is finite and imperfect over long contexts ("lost in the middle"):
   irrelevant tokens dilute the salient ones and can be attended to less reliably,
   lowering accuracy — while also costing money on every call.
2. Beats single: (a) an extract → reason → format pipeline where you want to inspect the
   extraction; (b) phases needing different models/effort (cheap extract, expensive
   reason). Doesn't beat single: an atomic, latency-critical task, or tightly coupled
   reasoning that's stronger as one Chain-of-Thought call.
3. The **minimum** the next step needs, as a **structured** result (e.g. JSON) so the
   next step consumes fields rather than re-parsing prose.
4. Caching reuses the longest byte-identical **prefix** from the start of the request;
   the first divergence stops reuse. So the most stable content must go first to form a
   long, reusable prefix.
5. It collapses — because the volatile timestamp is near the front, the identical prefix
   is only those few leading tokens; the 50K tokens after the change can't be reused, so
   you re-pay for them every call.
6. Any three of: compaction/summarization of old turns; sliding window + pinned facts;
   externalized memory; caching the stable head.

---

**Next:** Chapter 8 — *Prompt Testing, Evaluation, Versioning & Libraries*, where the
prompts and chains you just designed stop being artisanal one-offs and become
engineered artifacts you can measure, regression-test, version, and ship with
confidence.
