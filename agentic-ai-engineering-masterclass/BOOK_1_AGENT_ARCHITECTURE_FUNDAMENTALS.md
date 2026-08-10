# Agentic AI Engineering Masterclass
## Book 1 — Agent Architecture Fundamentals: The Loop, Planning, Memory, Reflection

**Cross-reference:** `AI_SYSTEMS_DEEPDIVE.md` §6.3 already covers the agent loop's mechanics
(goal → plan → tool → observe → reflect → repeat), termination conditions, and — the single
most important idea in that section — **when an agent is the wrong tool at all** (a fixed
sequence should be a pipeline, not an agent). Read that first. This book goes one level
deeper into three of that loop's steps: how planning actually works, what "memory" means
architecturally, and what reflection is actually doing computationally.

---

## Production Story
An agent is asked to "find and fix the failing test." Without genuine planning, it might try
running the test suite, notice a failure, immediately attempt a fix, fail, try another
fix, fail again — burning its entire step budget in a loop of unstructured attempts with no
growing understanding of *why* the test is failing. **A planning step that first decomposes
"fix the failing test" into "reproduce it → isolate the cause → form a hypothesis → make one
targeted change → verify" turns random flailing into the same disciplined debugging process a
senior engineer would use** — the difference between an agent that eventually stumbles into a
fix and one that reasons its way there.

## The Business Problem
An agent without real planning, memory, or reflection isn't actually agentic — it's a
tool-calling loop with a fancy name, prone to repeating failed approaches, forgetting earlier
context, and never genuinely reconsidering a bad initial approach. The cost isn't just wasted
tokens (though `AI_SYSTEMS_DEEPDIVE.md`'s cost discussion applies directly) — it's an agent
that looks autonomous in a demo and falls apart on any task longer than a few steps.

---

# Part I — Planning: Decomposition Strategies

## ReAct — Reasoning and Acting, interleaved
The foundational pattern most modern agent loops build on: at each step, the model produces an
explicit **thought** (reasoning about the current state and what to do next), then an
**action** (a tool call), then observes the **result**, and the next thought incorporates that
observation. **Why interleaving matters, not just having reasoning at all:** a plan made once,
upfront, with no revision opportunity, can't adapt when reality (a tool's actual result)
diverges from what was expected — ReAct's per-step reasoning is what lets the agent notice
"that didn't work as expected" and adjust, rather than blindly executing a stale plan.

## Plan-and-execute — decomposition before action
A different strategy: generate a **full multi-step plan upfront** (as a list, before taking
any action), then execute each step, potentially replanning if a step fails or reveals new
information. **The real tradeoff versus ReAct:** plan-and-execute is more efficient for tasks
with predictable structure (fewer wasted "thinking" tokens per step, since the reasoning
happened once, upfront) but less adaptive to genuine surprises mid-execution — ReAct's
per-step reasoning costs more but recovers better from the unexpected.

## Tree-of-thought and self-consistency — exploring multiple paths
Rather than committing to one reasoning path, generate **several** candidate plans/reasoning
chains, evaluate them (via the model itself, or a separate scoring step), and select or merge
the best — directly the same judge-panel/multiple-attempts pattern used elsewhere in this
prep set (the Workflow tool's "judge panel" pattern for generating and scoring independent
attempts). **The real cost:** genuinely multiplies token usage by the number of explored
paths — a legitimate technique for high-stakes, hard-to-verify decisions, overkill for routine
tool calls.

## Task decomposition — the practical skill underneath all three
Regardless of strategy, the core operation is breaking an ambiguous goal ("fix the app") into
concrete, verifiable sub-goals ("find what changed → reproduce the failure → isolate the
component → form a hypothesis → test it"). **A decomposition is good when each sub-goal has a
clear, checkable completion condition** — "investigate the bug" is a bad sub-goal (no way to
know when it's done); "reproduce the failure with a specific repro case" is a good one.

## Common mistakes
- **No explicit planning step at all** — jumping straight from goal to first tool call, with
  no stated reasoning — exactly the Production Story's unstructured flailing.
- **A plan with unverifiable sub-goals** — "understand the codebase" isn't checkable; "list
  every file that imports the failing module" is.
- **Using tree-of-thought's multi-path exploration for routine, low-stakes steps** — real
  token cost for a decision that didn't need it.

## Mental model
**ReAct is thinking out loud while walking — plan-and-execute is drawing the whole route
before the first step — tree-of-thought is sending three scouts down different paths and
picking whoever finds the way.** Different strategies for different terrain.

## Cheat sheet
```
ReAct → interleaved reason→act→observe, adapts well to surprises, costs more per step
Plan-and-execute → full plan upfront, efficient for predictable tasks, less adaptive
Tree-of-thought → multiple candidate paths, evaluated/selected — high cost, for hard decisions
Good sub-goal → has a clear, checkable completion condition. Bad sub-goal → vague, unverifiable.
```

## Exercise
Take "fix the failing test" from the Production Story. Write a plan-and-execute decomposition
with 5 concrete, individually-verifiable sub-goals — for each, state exactly how the agent
would know that sub-goal succeeded.

---

# Part II — Memory: What an Agent Actually Remembers, and How

## The core distinction: context-window memory vs. persistent memory
**Within a single run**, everything the agent has seen so far lives in its context window
(Book 1 of `genai-engineering-masterclass`) — the conversation history, tool results, its own
prior reasoning. This is genuinely **working memory**: it exists only for this run, and it's
subject to the same context-window limits and cost as any LLM call.

**Persistent memory** — surviving across separate runs/sessions — requires an explicit
architecture, because an LLM API call itself is stateless. Real mechanisms: a vector store of
past interactions (retrieved via the same RAG mechanics as `AI_SYSTEMS_DEEPDIVE.md` §6.1, just
applied to the agent's own history instead of a knowledge base), a structured database of
facts the agent has learned, or a simple running summary re-injected at the start of each new
session.

## Episodic vs. semantic memory — a useful distinction borrowed from cognitive science
- **Episodic** — specific past events ("in the last run, calling this API with these
  parameters failed with a 429") — useful for avoiding repeated specific mistakes
- **Semantic** — generalized facts/knowledge extracted from episodes ("this API has a strict
  rate limit and needs backoff") — more durable and more broadly useful than any single episode,
  but requires an extra step (summarization/extraction) to derive from raw episodic history

**The practical design question:** raw episodic logs grow unboundedly and cost more to include
in context over time; semantic memory requires investment (a summarization step) but stays
compact and useful indefinitely — a real engineering tradeoff, not just a taxonomy exercise.

## Context management — the practical skill within one run
As a long-running agent's context grows (many tool calls, many observations), it risks the
"lost in the middle" degradation from `genai-engineering-masterclass` Book 1. Real
mitigations: **summarizing** older parts of the trajectory instead of keeping every raw tool
result verbatim, and **selective retrieval** — only re-including context genuinely relevant to
the current step, rather than the agent's entire history by default.

## Common mistakes
- **Assuming an LLM API call has memory between separate calls** — it doesn't; anything not
  explicitly re-sent as context is simply gone, a genuinely common misunderstanding for
  engineers new to building with LLMs.
- **Keeping every raw tool result verbatim in context indefinitely** on a long-running agent —
  the direct cause of the same cost/attention-degradation issues from Book 1's context-window
  discussion, just realized cumulatively over many steps instead of one long prompt.
- **No persistent memory at all for a system that should learn across sessions** — an agent
  that repeats the exact same mistake every single run because nothing about a prior failure
  was ever recorded anywhere durable.

## Mental model
**Context-window memory is what's in your hands right now — persistent memory is what's
written in a notebook you can flip back to next time.** An agent with only the first forgets
everything the moment the conversation ends; one with only the second has no working memory
for the task actually in front of it. Real systems need both.

## Cheat sheet
```
Context-window memory → exists only for this run, subject to token limits/cost
Persistent memory → requires explicit architecture (vector store, DB, running summary)
Episodic → specific past events. Semantic → generalized, extracted knowledge. Different costs/uses.
Summarize/selectively retrieve → the real mitigation for a long-running agent's growing context
```

## Exercise
Design a persistent-memory architecture for a hypothetical long-running coding agent that
should get measurably better at a specific codebase over many sessions — what would it store
episodically vs. semantically, and how would it decide what's worth persisting at all?

---

# Part III — Reflection: Self-Critique, Computationally

## What reflection actually is, mechanically
Not a mystical "the agent thinks about its thinking" — concretely, an additional LLM call (or
step within a call) where the model is prompted to **evaluate its own prior output or
action** against the actual goal, before proceeding — "did that tool call actually accomplish
what I intended? Is there evidence it didn't?" This is a real, separate step from the
"observe" step in the ReAct loop — observation reports *what happened*; reflection asks
*whether what happened was actually good*.

## Why reflection catches errors a plain observation step misses
An agent's tool call can **succeed technically** (no error, a valid response returned) while
still **failing the actual goal** — a search tool returning results with no genuinely relevant
match, a code edit that compiles but doesn't fix the actual bug. A plain "did this error?"
check misses both; an explicit reflection step, prompted specifically to assess goal
achievement rather than just execution success, is what catches this class of silent failure.

## Self-correction loops — reflection with a retry mechanism attached
```
attempt → reflect ("did this work?") → if no: diagnose why → retry with adjusted approach
                                       → if yes: proceed
```
**The real design question: how many retries before giving up and escalating** (to a human,
or a fallback behavior)? An unbounded self-correction loop risks exactly the runaway-cost/
infinite-loop failure `AI_SYSTEMS_DEEPDIVE.md` already flags for the broader agent loop — a
reflection-driven retry loop needs the same step/budget cap discipline as the outer loop it's
nested inside.

## Common mistakes
- **No reflection step at all** — treating "the tool call didn't error" as equivalent to "the
  tool call achieved the goal," which they frequently aren't the same thing.
- **Unbounded self-correction** — a reflection loop with no retry cap can burn an entire
  token/step budget re-attempting a fundamentally flawed approach instead of escalating.
- **Reflection that only checks format/structure**, not actual goal achievement — a
  structurally valid, confidently-wrong output passes a shallow reflection check just as
  easily as a genuinely correct one.

## Mental model
**Observation is checking whether the oven timer went off. Reflection is actually tasting the
food.** A timer going off tells you the process completed; it tells you nothing about whether
the result is actually what you wanted.

## Cheat sheet
```
Observation → what happened (execution result). Reflection → was that actually good (goal check).
A technically-successful tool call can still fail the actual goal — reflection is what catches this
Self-correction loop = reflection + retry — needs the SAME budget/step cap as the outer agent loop
```

## Exercise
Design a reflection prompt for an agent that just ran a database query intended to answer a
user's question. What would the reflection step need to check, beyond "did the query execute
without error," to catch a technically-successful-but-goal-failing result?

---

# Series Roadmap
- **Book 1 (this book)** — Agent Architecture Fundamentals
- **Book 2** — Agent Types & Frameworks
- **Book 3** — Production Agentic Systems
