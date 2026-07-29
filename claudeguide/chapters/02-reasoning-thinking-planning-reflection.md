# Chapter 2 — Reasoning, Thinking Models, Planning & Reflection

> **Part I — Claude Fundamentals · Chapter 2 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain what "reasoning" actually means for an LLM, and why **thinking tokens**
   improve answers on hard problems without turning the model into a logic engine.
2. Use **adaptive thinking** and the **`effort`** dial deliberately — knowing when
   more thinking pays off, when it's wasted, and what it costs.
3. Distinguish the four cognitive moves you'll orchestrate throughout this book —
   **plan, execute, reflect, critique** — and recognize which the model does on its
   own versus which *you* must scaffold.
4. Read and (where useful) surface the model's thinking output, and understand why
   the raw chain of thought is not always returned.
5. Diagnose "overthinking" and "underthinking" and fix each.

## Prerequisites
- Chapter 1 (the model family and the three levers: model, thinking/effort, context).
- Comfort reading small Python/TypeScript snippets.

## Estimated study time
- **Reading:** 55–70 minutes. **With projects/exercises:** ~2.5 hours.

## Practical projects
- **P2.1** — Run the *same* hard prompt at `low`, `high`, and `max` effort; record
  answer quality, token usage, and latency; plot the trade-off.
- **P2.2** — Build a two-stage "draft → self-critique → revise" pipeline and measure
  whether the critique step actually improves the output.

## Exercises
Six, from recall to a cost/quality design decision.

## Common mistakes this chapter inoculates against
- Believing "the model thought for a long time" means "the answer is correct."
- Cranking effort to `max` everywhere and quietly tripling the bill.
- Setting a fixed numeric "thinking budget" (a deprecated pattern).
- Asking the model to "show its reasoning" in the *answer* and being surprised when
  that's refused or bloats output — instead of reading the thinking channel.
- Confusing the model's *internal* reflection with an *external* verification step
  that a separate, fresh-context reviewer would provide.

---

## 2.1 What "reasoning" means for a language model

In Chapter 1 we established that Claude predicts the next token. So what could
"reasoning" possibly mean for such a system?

Here is the key insight: **generating intermediate tokens gives the model more
computation to work with before it commits to an answer.** A transformer does a fixed
amount of computation per token. If the model must jump straight from a hard question
to a final answer in the very next tokens, it has almost no room to "work." But if it
first writes out a chain of intermediate steps — "let me identify the constraints…
step 1… step 2… therefore…" — each of those tokens is an opportunity to compute, and
later tokens can attend to (build on) earlier ones.

This is why the simple prompt **"think step by step"** measurably improves accuracy
on math, logic, and multi-step tasks: it induces the model to *spend more tokens
computing before answering.* Reasoning, mechanically, is **using output tokens as a
scratchpad.**

> **The engineer's reframing:** "thinking" is not the model becoming smarter. It is
> the model being *given room to compute*. That reframing tells you exactly when it
> helps (genuinely multi-step problems) and when it doesn't (lookup, classification,
> simple rewriting — there's nothing to work through).

### What it does *not* mean

Thinking tokens do **not** give the model a ground-truth checker, a theorem prover, or
immunity from error. A model can reason at length, confidently, to a wrong conclusion
— just as a person can. Longer visible reasoning correlates with better answers on
hard tasks, but it is **not proof of correctness**. Hold onto this; §2.6 returns to it.

---

## 2.2 Thinking models: from "budgets" to adaptive thinking

Early "reasoning model" designs asked you to specify a fixed **thinking budget** — a
hard number of tokens the model was allowed to spend reasoning (e.g. `budget_tokens:
8000`). This worked but was clumsy: you had to guess the right budget per task, and a
budget too small truncated the reasoning while one too large wasted money.

**Current Claude models replace this with *adaptive thinking*.** You turn thinking on
(or it's on by default, depending on the model) and the model itself decides *how
much* to think based on the difficulty it perceives. You no longer hand it a token
number. Instead you express intent through the **`effort`** dial.

> ⚠️ **This is a real API change, not a style preference.** On the newest models,
> passing the old `thinking: {type: "enabled", budget_tokens: N}` is **rejected with
> an error**. If you follow an older tutorial that sets `budget_tokens`, it is out of
> date. The modern pattern is `thinking: {type: "adaptive"}` plus `output_config.effort`.
> (Exact syntax and per-model rules live in Chapter 11; this chapter is about the
> *concepts and judgment*.)

A subtle but important default to know: on several current models, if you **omit** the
thinking parameter entirely, the model runs **without** thinking. To get adaptive
thinking you often must set it *explicitly*. "I didn't configure thinking, so surely
it's on" is a common wrong assumption — verify per model.

---

## 2.3 The `effort` dial: your primary reasoning control

`effort` is a coarse control — typically `low`, `medium`, `high`, `xhigh`, `max` —
that trades **thoroughness against token cost and latency**. It governs not just how
much the model thinks, but how much it *does*: lower effort means fewer, more
consolidated tool calls, less preamble, and terser output; higher effort means deeper
exploration, more verification, and more tokens.

### How to think about each level

| Effort | Use it for | Watch out for |
|---|---|---|
| `low` | Chat, simple lookups, classification, latency-sensitive paths | Under-thinking on anything genuinely multi-step |
| `medium` | A cost-conscious balance for everyday tasks | May trade off some peak quality |
| `high` | The sensible default for most intelligence-sensitive work | More tokens/latency than easy tasks need |
| `xhigh` | The best setting for hard coding and agentic work | Real cost; overkill for simple tasks |
| `max` | Correctness matters more than cost; the hardest problems | Diminishing returns; can *over*think |

Practical guidance distilled from how the current models behave:

- **Default to `high`** for work where quality matters, and treat `effort` as
  something you *tune per route*, not set once globally.
- Use **`xhigh`** for demanding coding and agentic tasks — on the newest models this
  is often the sweet spot for those workloads.
- Reserve **`max`** for cases where being right dominates cost. Above a point, more
  effort yields diminishing (sometimes negative) returns as the model over-explores.
- Drop to **`low`** for subagents and simple, high-volume, or latency-critical steps.

> **Cost intuition:** effort multiplies the *output+thinking* tokens, which are the
> expensive ones (recall output is ~5× input price). Raising effort on a high-volume
> route can quietly dominate your bill. Always pair an effort increase with a
> measurement of the quality it actually buys (Project P2.1).

### The non-monotonic reality

It is tempting to assume "more effort is always at least as good." That's false in
practice. On easy tasks, high effort produces **overthinking**: the model second-
guesses, explores irrelevant branches, and can talk itself out of a correct simple
answer. The right amount of thinking is task-dependent, which is exactly why a *dial*
you tune beats a fixed maximum.

---

## 2.4 The four cognitive moves: plan, execute, reflect, critique

Almost every sophisticated Claude workflow in this book is a choreography of four
moves. Naming them now gives you vocabulary for the rest of the book.

```mermaid
flowchart LR
    P[PLAN<br/>decompose the goal] --> E[EXECUTE<br/>take steps / call tools]
    E --> R[REFLECT<br/>check own work]
    R -->|good enough| D[Deliver]
    R -->|not yet| P
    R -.->|stronger check| C[CRITIQUE<br/>separate reviewer]
    C --> P
```

**1. Plan.** Break a goal into ordered sub-steps before acting. Modern models plan
well on their own, *especially* when you (a) give the full task specification up
front in one clear turn and (b) run at sufficient effort. Vague, drip-fed
requirements produce worse plans and more wasted tokens. **Front-load the goal.**

**2. Execute.** Carry out the steps — often by calling tools (Chapter 11) in a loop.
This is where agents live (Chapter 12).

**3. Reflect (self-critique).** The model reviews its *own* output: "Did I satisfy
every constraint? Are there bugs? Did I miss a case?" This is cheap and often helps —
but it has a ceiling: a model reflecting in the *same* context that produced the
answer shares that context's blind spots.

**4. Critique (external verification).** A *separate* model call — ideally with
**fresh context** and a skeptical, adversarial instruction ("try to find what's
wrong") — reviews the work. Because it doesn't share the original's assumptions, it
catches classes of error self-reflection misses. This is the principle behind serious
code review, fact-checking, and the "adversarial verification" patterns you'll see in
multi-agent systems (Chapter 20) and the projects in Part XII.

> **The single most important distinction in this chapter:** *self-reflection* and
> *external critique* are not the same tool. Self-reflection improves an answer within
> its own worldview; external critique attacks it from outside. When correctness
> matters, you want the second, not just the first.

### Who does what automatically?

- **Plan and execute:** modern models do these largely on their own inside a single
  agentic turn, given a clear goal and enough effort.
- **Reflect:** partly automatic (adaptive thinking includes self-checking), but you
  can and often should prompt for it explicitly on important outputs.
- **Critique:** *you* must architect this. It requires a second, independent call.
  The model will not spontaneously spin up a skeptical fresh-context reviewer of
  itself — that's a system you design.

---

## 2.5 Reading the model's thinking (and why you sometimes can't)

When thinking is on, the response contains **thinking blocks** in addition to the
final answer. But there's important nuance about what you actually get to see:

- On current top-tier models, the **raw, verbatim chain of thought is not returned.**
  You can request a **summarized** view of the reasoning (`display: "summarized"`), or
  the default may **omit** the thinking text (the blocks are present but empty).
- If your product *streams* reasoning to users (a "thinking…" panel), you generally
  must **opt into** the summarized display explicitly, or users will see a long pause
  before any output as the model thinks silently.
- Thinking is **billed the same** whether or not you display it — `display` controls
  visibility, not whether thinking happens.

Two consequences for engineers:

1. **Don't try to extract the model's private reasoning by prompting for it in the
   answer.** On some models, requests engineered to dump the internal chain of thought
   into the response can be refused. If you need reasoning visibility, use the
   *summarized thinking channel*, not a prompt trick.
2. **When continuing a conversation, pass thinking blocks back unchanged** (on the
   same model). Editing or fabricating them breaks the turn. The mechanics are in
   Chapter 11; the principle is: thinking blocks are the model's, not yours to rewrite.

---

## 2.6 Overthinking, underthinking, and how to diagnose each

Two failure modes, opposite cures.

**Underthinking** — the answer is shallow, skips steps, or gets a multi-step problem
wrong quickly. Symptoms: fast, short, confidently wrong on something that clearly
needed working-through. **Cure:** raise `effort` (the first lever, before prompting
tricks); ensure thinking is actually on; give a clearer, fuller task spec.

**Overthinking** — on an easy task the model rambles, explores irrelevant
possibilities, over-engineers a solution, or talks itself out of a correct simple
answer. Symptoms: bloated output, unnecessary abstractions, hedging. **Cure:** lower
`effort`; add an explicit scope instruction ("do the simplest thing that works; don't
add abstractions or handle cases that can't occur"); on some models, avoid trigger
words that over-induce reasoning.

> **Diagnostic habit:** when an answer disappoints, first ask *"is this an effort
> problem or a prompt problem?"* Adjusting effort is often faster and cheaper than
> rewriting the prompt — and Project P2.1 builds the intuition for reading which it is.

### Reasoning is a signal, not a proof

Restating the Chapter's central caution because it's where teams get burned:
**longer or more elaborate reasoning is evidence of effort, not a guarantee of
correctness.** A model can produce a beautiful, step-by-step derivation to a wrong
answer. This is *precisely* why the external-critique move (§2.4) exists, and why
production systems that care about correctness verify outputs against something
outside the model's own reasoning — tests, tools, a fresh-context reviewer, ground-
truth data. Never let "it thought hard" substitute for "we checked."

---

## Summary

- **Reasoning = using tokens to compute before answering.** "Think step by step"
  works because it buys the model computation, not because it makes the model a logic
  engine.
- Fixed **thinking budgets are deprecated**; current models use **adaptive thinking**
  plus the **`effort`** dial. On some models, omitting the thinking config means *no*
  thinking — set it explicitly.
- `effort` trades quality against **token cost and latency**, and the relationship is
  **non-monotonic** — more is not always better. Default `high`; `xhigh` for hard
  coding/agentic; `max` sparingly; `low` for simple/high-volume.
- Four cognitive moves — **plan, execute, reflect, critique** — recur throughout the
  book. Plan/execute are largely automatic given a clear goal; reflection is partly
  automatic; **external critique you must architect**.
- The **raw chain of thought is often not returned** — use summarized display, don't
  prompt-extract it, and pass thinking blocks back unchanged when continuing.
- **Reasoning is a signal, not a proof.** Verify important outputs outside the model's
  own reasoning.

## Key takeaways
1. Thinking is rented compute — spend it where the problem is genuinely hard.
2. `effort` is your primary reasoning dial; tune it per route and measure the quality
   it buys.
3. Self-reflection ≠ external critique. For correctness, get an independent check.
4. Front-load the full goal; vague, incremental requirements waste thinking.

## Cheat sheet

| Situation | Move |
|---|---|
| Multi-step reasoning task | Ensure thinking on; `effort: high`/`xhigh` |
| High-volume/simple/latency-critical | `effort: low`; consider thinking off |
| Answer shallow / skips steps (underthinking) | Raise effort; fuller task spec |
| Answer bloated / over-engineered (overthinking) | Lower effort; explicit "keep it simple" scope |
| Need users to see reasoning | Opt into **summarized** thinking display |
| Correctness truly matters | Add **external** fresh-context critique + real verification (tests/tools) |
| Continuing a conversation | Pass thinking blocks back **unchanged** |
| Tempted to set `budget_tokens` | Don't — use adaptive thinking + `effort` |

## Quiz (answers below)
1. Mechanically, why does "think step by step" improve accuracy on hard problems?
2. What replaced fixed thinking budgets on current models?
3. Give one task where raising `effort` is wasted, and one where it's essential.
4. What's the difference between self-reflection and external critique, and when do
   you need the second?
5. Your product shows a "thinking…" panel but users see a long silent pause. What did
   you likely forget to configure?
6. True or false: elaborate visible reasoning proves the answer is correct. Explain.

## Interview questions (what a strong answer covers)
1. **"What does it mean for an LLM to 'reason'?"** — Intermediate tokens = more
   compute before committing; scratchpad effect; not a logic engine; signal not proof.
2. **"How do you control how hard Claude works, and what does it cost?"** — Adaptive
   thinking + `effort`; output/thinking tokens are the expensive ones; non-monotonic;
   tune per route with measurement.
3. **"How would you build a system that produces *correct* code, not just plausible
   code?"** — Plan/execute, then **external** adversarial critique with fresh context,
   plus real verification (run tests/tools) — not just self-reflection.
4. **"You're told to just set effort to max everywhere. Push back."** — Cost (~triples
   output tokens), latency, overthinking on easy tasks, diminishing returns; tune per
   route instead.
5. **"Why might you not be able to see the model's exact reasoning?"** — Raw CoT often
   not returned; summarized display is the supported channel; billing is unaffected;
   prompt-extraction can be refused.

## Practice exercises
1. **(Recall)** Name the four cognitive moves and say which one you must architect
   yourself.
2. **(Mechanism)** Explain, in terms of per-token computation, why a model given no
   room to "work" struggles on a 5-step logic puzzle.
3. **(Diagnosis)** An agent writes over-engineered code with needless abstractions for
   a one-line fix. Underthinking or overthinking? What two changes do you make?
4. **(Design)** Design a "draft then verify" pipeline for a legal-clause extractor
   where false positives are costly. Where does external critique go, and what
   *non-model* verification could you add?
5. **(Trade-off)** On a route processing 2M requests/day, `high` beats `medium` by 4%
   accuracy at 2.2× the token cost. How do you decide, and what would change your mind?
6. **(Judgment)** A teammate proposes prompting the model to "print your full internal
   reasoning so we can audit it." Give two problems and the correct alternative.

## Mini-project — "Draft → Critique → Revise"
Build a three-call pipeline for a task of your choice (e.g. "write a function that
parses ISO-8601 durations"):
1. **Draft** with Sonnet at `medium`.
2. **Critique** with a *separate* call (fresh context, adversarial prompt: "find bugs,
   missing cases, and violated constraints; assume there is at least one").
3. **Revise** the draft using the critique.
Measure: does the revision beat the draft? Then run an ablation — replace step 2 with
*self*-reflection in the same context and compare. You'll feel the difference between
reflection and external critique firsthand. (This pattern scales directly into the
multi-agent review pipeline in Part XII.)

---

### Quiz answers
1. Intermediate tokens give the model more computation before committing to an answer,
   and later tokens can build on earlier ones (a scratchpad).
2. **Adaptive thinking** (the model decides how much to think) plus the **`effort`**
   dial; explicit numeric `budget_tokens` is deprecated/rejected on new models.
3. Wasted: classifying short messages / simple lookups. Essential: multi-step math,
   complex refactors, long-horizon agentic tasks.
4. Self-reflection reviews the answer within the same context (shares its blind
   spots); external critique is an independent, fresh-context, adversarial review. You
   need the second when correctness matters.
5. You didn't opt into **summarized** thinking display; the model is thinking silently
   before emitting output.
6. **False.** More reasoning correlates with better answers on hard tasks but is not
   proof — models can reason confidently to wrong conclusions; verify externally.

---

**Next:** Chapter 3 — *Context Windows, Long Context & Memory Concepts*, where we turn
the "context" lever into a discipline: how attention degrades across a huge window,
what "lost in the middle" means, and how memory (in-context, external, and cross-
session) actually works.
