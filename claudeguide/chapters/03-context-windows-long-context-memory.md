# Chapter 3 — Context Windows, Long Context & Memory Concepts

> **Part I — Claude Fundamentals · Chapter 3 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain precisely what the **context window** is, what shares it, and why a *full*
   window is not the same as an *effective* one.
2. Describe how attention degrades across very large windows — **"lost in the middle"**
   and **"context rot"** — and lay out a prompt so the signal survives.
3. Distinguish **maximum context** from **effective context**, and reason about the
   real cost and latency of 1M-token requests.
4. Tell apart the three kinds of memory an engineer works with — **in-context**,
   **external**, and **cross-session** — and know when each applies.
5. Use the **memory tool** concept and **context editing** (compaction: summarize vs.
   prune) to run agents past the window limit without losing the thread.
6. Decide, with a defensible rule, **when long context beats retrieval** and when
   retrieval beats long context.

## Prerequisites
- Chapter 1 (the model family, tokens, the three levers) and Chapter 2 (thinking/effort).
- Comfort reading small Python/TypeScript snippets.

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~2.5–3 hours.

## Practical projects
- **P3.1** — Build a "needle in a haystack" harness: hide a fact at positions 5%, 50%,
  and 95% of a 200K-token document and measure recall at each depth.
- **P3.2** — Implement a conversation loop that compacts its own history (summarize the
  oldest turns, keep the newest verbatim) and never exceeds a token ceiling.

## Exercises
Six exercises at the end, from recall to a long-context-vs-retrieval design decision.

## Common mistakes this chapter inoculates against
- Treating the context window as free storage — "it fits, so paste it all in."
- Assuming a 1M-token window means the model attends to all 1M tokens equally.
- Burying the one instruction that matters in the middle of a huge dump.
- Confusing **in-context memory** (this request) with **persistent memory** (across
  sessions) and expecting the model to "remember" a past chat it was never given.
- Reaching for a 1M-token prompt when a 4K-token retrieval would be faster, cheaper,
  and *more* accurate.

---

## 3.1 What the context window actually is

The **context window** is the maximum number of tokens a single `POST /v1/messages`
request may span. Everything the model can "see" for that request lives inside it and
competes for the same budget:

- the **tool definitions** (`tools`),
- the **system prompt** (`system`),
- the entire **message history** (every prior user/assistant turn you resend),
- any **documents, transcripts, or tool results** you've pasted or appended,
- **and the model's own output**, including its thinking tokens.

That last point trips people up. Output is not billed against a separate pool of
space — it grows *into* the same window. If you fill a 1M-token window with 999K
tokens of input, you have almost no room left for the model to answer. As of early
2026, top-tier Claude models (Fable 5, Opus 4.8, Sonnet 5) offer a **1,000,000-token**
context window with a **128K** maximum output; Haiku 4.5 offers **200K** context and
**64K** output. Confirm live values with `GET /v1/models/{id}` — never hard-code them
(Chapter 1, §1.5).

> **Mental model:** the context window is the model's *working memory* for one request
> — a whiteboard, not a hard drive. It is wiped between independent requests. Anything
> you want the model to "remember" next time, *you* must put back on the whiteboard.

There is no state carried between two separate API calls unless you carry it. The chat
UI and Claude Code create the *illusion* of memory by resending prior turns each time.
Underneath, every request is stateless and self-contained. Internalize this early: it
is the root of half the confusion beginners have about "why did Claude forget?"

---

## 3.2 Maximum context vs. effective context

Here is the single most important idea in this chapter, and the one most often missed:

> **Maximum context** is how many tokens the window *accepts*. **Effective context**
> is how many tokens the model can *reliably use* before quality degrades. They are
> not the same number, and the gap widens as the window fills.

A transformer attends to every token in the window, but attention is a finite resource
spread across the whole sequence. As the input grows, the model's ability to precisely
retrieve and integrate any *particular* fact softens. Accuracy on a "find and use this
one detail" task typically stays high through the early portion of a large window and
then sags — gently at first, then more — as you push toward the maximum. The window
does not "break" at some cliff; it *erodes*.

Two named phenomena describe this erosion:

- **Lost in the middle.** Models attend most strongly to the **beginning** and the
  **end** of a long context, and least strongly to the **middle**. A fact placed at the
  50% mark of a huge document is materially harder for the model to recall than the same
  fact at the top or bottom. This is a robust, repeatedly observed effect across long-
  context LLMs, not a Claude quirk.
- **Context rot.** As a context window fills with more tokens — especially loosely
  relevant or redundant ones — overall answer quality drifts *down*, not up. More
  context is not monotonically better; past a point, added tokens dilute the signal and
  the model's precision decays. (You met this in Chapter 1 as the caution against
  "filling" the window.)

```mermaid
flowchart LR
    subgraph Window["A large context window"]
      A[Start<br/>strong attention] --- B[Middle<br/>weak attention<br/>'lost in the middle'] --- C[End<br/>strong attention]
    end
    A -.high recall.-> R((Reliable))
    C -.high recall.-> R
    B -.low recall.-> U((Unreliable))
```

### What this means for how you lay out a prompt

- **Put the load-bearing instruction and the most critical facts at the top or the
  bottom**, never buried mid-document. A common, effective pattern: instructions at the
  top, reference material in the middle, and a short restatement of the key task at the
  very end (the "sandwich").
- **Order documents by relevance, not chronology**, when you can. The most important
  source should not sit at the 50% mark of a 40-document dump.
- **Less is often more.** Trimming a 300K-token context to the 20K tokens that actually
  matter frequently *raises* accuracy and *cuts* cost and latency simultaneously. This
  is context engineering (Chapter 7), and it is one of the highest-leverage skills in
  this book.

> **Rule of thumb:** design for **effective** context, bill for **maximum** context.
> The window's size is a ceiling you rarely want to approach, not a target to hit.

---

## 3.3 The realities of 1M-token context: cost, latency, and when it's worth it

A million-token window is a genuine capability — roughly a large codebase, a stack of
contracts, or several books in a single request. But it is not free along any axis.

| Dimension | What a near-full 1M request costs you |
|---|---|
| **Money** | You pay input rates on *every* token, every request. At Opus 4.8's ~$5/1M input, a 900K-token prompt is ~$4.50 **before the model writes a word** — and you pay it again on the next turn if you resend the history. |
| **Latency** | Time-to-first-token grows with input size; the model must process the whole prompt before answering. Huge prompts feel slow. |
| **Quality** | Effective context (§3.2) means precision on any specific fact declines as you approach the max. Bigger can be *worse*. |
| **Repetition** | In a multi-turn agent, an unmanaged history is resent every turn — so a large context is a cost you pay *per turn*, not once. |

Two levers blunt these costs and you should reach for them by reflex:

- **Prompt caching.** The API caches a **prefix** of your request (recall the
  `tools → system → messages` order from Chapter 1). Stable, reused content placed at
  the front — a big system prompt, a fixed knowledge base, tool definitions — can be
  cached so subsequent requests reprocess it far more cheaply. Large-context workloads
  live or die on caching. (Depth in Chapter 22.)
- **Streaming.** Large outputs *require* streaming, or you risk HTTP timeouts before the
  full response returns. Treat streaming as mandatory above a few thousand output tokens.

> **When a 1M prompt is genuinely the right tool:** a one-shot, whole-corpus reasoning
> task where the *relationships across the whole* matter and you cannot know in advance
> which fragment is relevant — e.g. "find every place these 40 files' assumptions
> contradict each other." That is a job long context does and retrieval cannot. For
> "answer a question whose answer lives in one known section," retrieval wins (§3.7).

---

## 3.4 Three kinds of memory an engineer works with

"Memory" is an overloaded word. Separate it into three distinct mechanisms, because
they have different lifetimes, costs, and failure modes.

```mermaid
flowchart TD
    Q[The model needs to 'remember' something] --> A{How long must it persist?}
    A -->|Only this request| IC[In-context memory<br/>tokens in the window]
    A -->|Across requests / bigger than window| EX[External memory<br/>store + retrieve on demand]
    A -->|Across sessions & time| CS[Cross-session memory<br/>persisted profile / notes]
```

**1. In-context memory** — everything currently in the window (§3.1). It is instant,
perfectly faithful (the model sees the exact tokens), and gone the moment the request
ends. Its limits are the window size and effective-context erosion. This is the *only*
memory the raw model has.

**2. External memory** — a store *outside* the model (a database, vector store, file
system, knowledge graph) that your code reads from and writes to, injecting the
relevant pieces into the window at request time. This is how you exceed the window: you
keep the corpus outside and pull in only what's needed. Retrieval-Augmented Generation
(RAG, Chapter 20) is the canonical pattern; a plain file the agent reads and writes is
the simplest form.

**3. Cross-session memory** — external memory whose *purpose* is to persist facts about
a user or task **across separate sessions and over time**: preferences, prior
decisions, an evolving project state. "Remember that I prefer TypeScript" only works if
something wrote that fact to a durable store and re-injects it into future sessions.
The model does not do this on its own — *you or the platform's memory feature* must.

| Memory kind | Lifetime | Where it lives | Cost model | Fidelity |
|---|---|---|---|---|
| In-context | One request | The token window | Paid per token, every request | Exact (until eviction) |
| External | As long as you keep it | Your DB / vector store / files | Storage + retrieval + injected tokens | As good as retrieval |
| Cross-session | Indefinite | Durable store, re-injected | Storage + selection + tokens | As good as what you saved |

> **The trap:** expecting a fresh session to "remember" a past conversation it was
> never given. Unless your system persisted something and re-injected it, session two
> starts with a blank whiteboard. Cross-session memory is a *feature you build or
> enable*, not an inherent model property.

---

## 3.5 The memory tool concept

Modern agentic setups give the model an explicit **memory tool** — a small, structured
interface (typically backed by a directory of files or a key-value store) that lets the
model **write notes to itself and read them back later**. Conceptually it is external
memory that the *model* controls, via tool calls, rather than your code controlling it.

How it works, at the concept level (mechanics and exact tool schemas are in Chapters 11
and 13):

- The model is given tools like `memory.write(path, content)`, `memory.read(path)`,
  and `memory.list()`.
- During a task, when it learns something worth keeping — a decision, a discovered
  constraint, a running summary — it **writes it to the memory store**.
- On a later turn or a later session, it **reads the store back** into context, so the
  knowledge survives even though the original tokens fell out of the window.

Why this matters: it decouples what the model *knows* from what currently fits in the
window. A long-running agent can accumulate durable state across hundreds of turns
without you resending the entire history each time — it keeps a compact set of notes and
rehydrates the relevant ones on demand.

**When to use it:** long-horizon agents, multi-session workflows, anything where the
task outlives a single window. **When not to:** short, single-shot tasks — the memory
tool adds tool-call round-trips and complexity that a self-contained prompt doesn't
need. **Token cost:** each write and read is tokens (the tool call plus the content),
and rehydrated notes occupy context like anything else — so keep notes terse and
retrieve selectively. The failure mode to watch: a memory store that grows without
curation becomes its own context-rot problem when reloaded.

---

## 3.6 Context editing: compaction, summarize vs. prune

When a conversation or agent run approaches the window limit, you cannot simply keep
appending — you'll hit the ceiling, and long before that you'll hit effective-context
erosion. **Context editing** (also called **compaction**) is the discipline of actively
managing what stays in the window. Two core operations:

- **Summarize (compress).** Replace a span of older turns with a shorter summary that
  preserves the decisions, facts, and state that matter. You *lose detail* but *keep
  meaning* in far fewer tokens. This is the workhorse for long conversations and agent
  runs: "here's what happened in the first 200 turns, in 500 tokens."
- **Prune (drop).** Remove content outright — stale tool results, superseded drafts,
  redundant boilerplate, an image you no longer need. You lose it entirely. Pruning is
  right when the content is genuinely dead weight, not just old.

```mermaid
flowchart LR
    H[Growing history<br/>approaching window limit] --> D{Is the old content<br/>still needed?}
    D -->|Meaning yes, detail no| S[SUMMARIZE<br/>compress to a digest]
    D -->|No longer needed| P[PRUNE<br/>drop it]
    D -->|Yes, verbatim| K[KEEP<br/>often the newest turns]
    S --> W[Reconstructed compact window]
    P --> W
    K --> W
```

A robust compaction policy for a long agent loop looks like this:

1. **Keep the system prompt and tool definitions** at the front (also good for caching).
2. **Keep the last N turns verbatim** — recency is where the model needs full fidelity,
   and the end of the window has strong attention (§3.2).
3. **Summarize the middle** — the oldest turns collapse into a running digest.
4. **Prune dead artifacts** — large tool outputs already acted on, obsolete drafts.
5. **Optionally persist** critical facts to the **memory tool** (§3.5) so a summary
   losing detail doesn't lose something you'll need later.

**Trade-offs.** Summarization costs an *extra model call* (tokens and latency) and can
silently drop a detail that turns out to matter — the classic compaction bug is "the
summary forgot the one constraint the user cares about." Pruning is cheap but
irreversible within the session. The engineering judgment is *what is safe to forget*,
and the safety net is writing must-keep facts to durable memory before you compress.
Many agent frameworks and Claude Code perform this compaction automatically as a long
session grows; understanding the mechanism lets you tune it and diagnose it when a
summary drops something important.

> **Cost intuition:** compaction trades a small, predictable summarization cost now
> against a large, growing per-turn cost later (resending an ever-bigger history). On
> any conversation past a few dozen turns, compaction usually *saves* money and *raises*
> quality by fighting context rot.

---

## 3.7 Long context vs. retrieval: when each wins

This is the decision that most often separates a fast, cheap, accurate system from a
slow, expensive, mediocre one. Both put relevant information in the window; they differ
in *how much* and *how selectively*.

- **Long context** = put the whole corpus in the window and let the model attend to it.
- **Retrieval (RAG)** = keep the corpus in external memory, fetch only the few relevant
  chunks per query, and inject just those.

| Factor | Long context favored | Retrieval favored |
|---|---|---|
| Corpus size | Fits comfortably in effective context | Far larger than any window |
| Query pattern | One-shot, whole-corpus reasoning | Many queries, each hitting a small slice |
| Which part is relevant? | Unknown / relationships span the whole | Knowable / localized to sections |
| Freshness | Static within the session | Changes often; index stays current |
| Cost per query | High (pay for all tokens each time) | Low (pay for a few chunks) |
| Latency | High (process everything) | Low (small prompt) |
| Precision risk | Context rot / lost-in-the-middle | Retrieval miss (fetched the wrong chunk) |

**Decision rule:** if the answer to a query reliably lives in a *knowable, small* part
of a *large* corpus, **retrieve**. If the task genuinely needs the model to reason over
the *relationships across the whole* corpus and it fits in effective context,
**long-context** it. Many production systems do **both**: retrieve to narrow a huge
corpus down to a few thousand relevant tokens, *then* let the model reason over that
focused context. Retrieval and long context are collaborators, not rivals.

> A pointed example. "Which clauses in these 12 uploaded contracts conflict?" → long
> context: the relationships span all of them, and 12 contracts fit. "What's our refund
> policy?" over a 10,000-document knowledge base → retrieval: the answer is in one or
> two documents you can find, and dumping 10,000 docs is impossible, slow, and would rot
> the context anyway.

---

## 3.8 Worked example: a support agent that runs all day

Imagine an agent handling a customer's support thread over an eight-hour session with
hundreds of messages, backed by a 50,000-article help center.

- **In-context memory** holds the live conversation — the last dozen turns verbatim so
  the model has full fidelity on the immediate exchange.
- **Retrieval** pulls the 3–5 help-center articles relevant to the current question from
  the 50K-article store (external memory). Dumping all 50K articles is impossible and
  would rot the context; retrieval keeps the prompt small and sharp.
- **Compaction** runs as the thread grows: the first hour of resolved back-and-forth is
  summarized to "customer on Plan Pro, already tried steps A/B, issue is X," and stale
  tool outputs are pruned.
- **The memory tool / cross-session memory** persists durable facts — "this customer
  prefers email, account tier Pro, prior ticket #4471 about the same integration" — so
  tomorrow's session starts warm instead of blank.
- **Prompt layout** puts the standing instructions and the current question at the top
  and bottom of the window; the retrieved articles sit in the middle where a *miss*
  costs less than a missed instruction would.

Every concept in this chapter shows up in that one agent — and none of them is "just
use a bigger window." The bigger window is the fallback, not the strategy.

---

## Summary

- The **context window** is per-request working memory shared by tools, system prompt,
  history, documents, **and output**. It is stateless between requests — memory across
  requests is something *you* build.
- **Maximum context ≠ effective context.** Attention erodes as the window fills;
  **lost-in-the-middle** and **context rot** are real. Design for effective context;
  put critical content at the top and bottom.
- **1M-token requests** cost real money, latency, and precision every turn. **Prompt
  caching** and **streaming** are near-mandatory at scale; a full window is a ceiling,
  not a target.
- Three memories: **in-context** (this request), **external** (store + retrieve), and
  **cross-session** (durable, re-injected). Only in-context is inherent to the model.
- The **memory tool** lets the model write notes to itself and read them back, decoupling
  what it knows from what fits in the window.
- **Context editing / compaction** manages a full window by **summarizing** (keep
  meaning, lose detail) and **pruning** (drop dead weight); persist must-keep facts first.
- **Long context vs. retrieval:** retrieve when the answer is localized in a large
  corpus; use long context when reasoning spans the whole and it fits. Often do both.

## Key takeaways
1. A window that *fits* your data is not a window that *uses* it well — design for
   effective context.
2. Position matters: the middle of a huge prompt is where facts go to hide.
3. Memory across time is engineered, not innate — pick in-context, external, or
   cross-session deliberately.
4. Compaction and retrieval are how real systems run past the window; a bigger window is
   the last resort, not the plan.

## Cheat sheet

| Situation | Move |
|---|---|
| Critical instruction in a huge prompt | Put it at the **top and bottom**, not the middle |
| Prompt feels slow / expensive | Trim to effective context; enable **prompt caching**; **stream** output |
| Answer lives in one section of a big corpus | **Retrieve** those chunks, don't dump the corpus |
| Reasoning spans the whole (fitting) corpus | **Long context** — put it all in |
| Conversation approaching the window limit | **Compact**: summarize old turns, prune dead artifacts, keep newest verbatim |
| Agent must remember across turns/sessions | **Memory tool** / cross-session store; persist terse notes |
| Fresh session "forgot" everything | Expected — re-inject persisted memory; the window is stateless |
| Tempted to fill the 1M window | Don't — bigger can be worse (context rot) and costs per turn |

## Quiz (answers below)
1. Name four things that share the context window besides the model's output.
2. What is the difference between maximum and effective context?
3. Where in a long prompt is a single fact hardest for the model to recall, and why?
4. Distinguish in-context, external, and cross-session memory in one sentence each.
5. When would you summarize versus prune during compaction?
6. Give one task where long context beats retrieval and one where retrieval wins.

## Interview questions (what a strong answer covers)
1. **"Why isn't a 1M-token window a reason to stop doing retrieval?"** — Effective vs.
   maximum context; context rot / lost-in-the-middle; per-turn cost and latency;
   retrieval keeps prompts small, cheap, and sharp; often combine both.
2. **"How would you build an agent that remembers a user across sessions?"** — Cross-
   session memory: a durable external store written to and re-injected; the window is
   stateless; the memory tool concept; keep notes terse and selective.
3. **"Your long conversation is degrading in quality. Diagnose and fix."** — Context rot
   from an unmanaged growing history; compaction (summarize old, prune dead, keep newest
   verbatim); persist must-keep facts before compressing.
4. **"Where do you place the most important instruction in a big prompt, and why?"** —
   Top and/or bottom; attention is strongest at the ends, weakest in the middle (lost in
   the middle).
5. **"What does long context cost that people forget?"** — Input tokens on every token
   every turn; time-to-first-token; precision erosion near the max; caching and
   streaming as mitigations.

## Practice exercises
1. **(Recall)** List the three kinds of memory and give each a one-line lifetime.
2. **(Mechanism)** Explain, in terms of attention, why a fact at the 50% mark of a 500K-
   token prompt is harder to recall than the same fact at the top.
3. **(Diagnosis)** A 400-turn agent conversation has gotten vague and started
   contradicting earlier decisions. Name the phenomenon and the fix.
4. **(Design)** Design the memory strategy for a coding agent that works on one repo
   across many days. Which facts go in-context, which to the memory tool, which are
   pruned?
5. **(Trade-off)** You can answer a query by (a) pasting a 300K-token manual every time
   or (b) retrieving 4K relevant tokens. Give three axes on which (b) wins and one case
   where (a) is defensible.
6. **(Judgment)** A teammate says "1M context means we can delete our vector database."
   Give two reasons to push back and one condition under which they'd be right.

## Mini-project — "Self-compacting chat loop"
Build a chat loop that never exceeds a fixed token ceiling (say 40K):
1. On each turn, count the tokens of the running history (use the model's token counter,
   not `tiktoken`).
2. When you cross a threshold, **summarize** the oldest turns into a compact digest and
   replace them, keep the newest N turns verbatim, and **prune** any large tool outputs
   already used.
3. Log tokens-in and quality before/after compaction over a long session.
As a stretch, add a tiny **memory file** the loop writes durable facts to and reloads at
the start of a new session — your first taste of cross-session memory. (This scales
directly into the agent-memory patterns in Part XII.)

---

### Quiz answers
1. Tool definitions, the system prompt, the message history, and pasted
   documents/tool results (any four).
2. Maximum context is how many tokens the window *accepts*; effective context is how
   many it can *reliably use* before quality degrades — the second is smaller and shrinks
   as the window fills.
3. In the **middle** — attention is strongest at the beginning and end of a long context
   and weakest in the middle ("lost in the middle").
4. In-context: tokens in the current window, gone when the request ends. External: a
   store outside the model you read/write and inject from. Cross-session: durable
   external memory re-injected across separate sessions over time.
5. **Summarize** when the meaning/decisions still matter but the detail doesn't (compress
   old turns); **prune** when the content is genuinely dead weight (stale tool results,
   obsolete drafts).
6. Long context wins on whole-corpus reasoning over a fitting corpus (e.g. finding
   contradictions across 12 contracts); retrieval wins when a localized answer lives in a
   large corpus (e.g. a refund policy in a 10K-document knowledge base).

---

**Next:** Chapter 4 — *Hallucinations, Strengths, Weaknesses & the Prompt Lifecycle*,
where we trace why a next-token predictor invents facts, taxonomize the ways it goes
wrong, and turn prompting into a disciplined lifecycle from design to monitoring.
