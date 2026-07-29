# Chapter 6 — Chain-of-Thought, Tree-of-Thought, Reflection & Self-Critique

> **Part II — Prompt Engineering · Chapter 6 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain **chain-of-thought (CoT)** prompting mechanically, and decide when explicit
   "think step by step" still helps versus when it's **redundant** because the model
   already reasons internally (the adaptive thinking of Chapter 2).
2. Apply **tree-of-thought (ToT)**, **self-consistency**, and other *deliberate* /
   multi-path techniques — and honestly weigh their steep token cost against their
   accuracy gains.
3. Distinguish **reflection**, **self-critique**, and **external critique**, and pick
   the right one for the correctness bar you're targeting.
4. Use **least-to-most** and **decomposition** prompting to make hard problems
   tractable.
5. Estimate the token cost of each technique and choose the *cheapest one that meets
   the accuracy bar* — the recurring discipline of this book.

## Prerequisites
- Chapter 2 (adaptive thinking, the `effort` dial, the four cognitive moves:
  plan/execute/reflect/critique).
- Chapter 5 (XML structuring, delimiters, structured output) — we reuse those to
  capture and parse reasoning cleanly.

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P6.1** — Take a set of 20 multi-step word problems. Run (a) zero-shot, (b) explicit
  CoT, (c) CoT + self-consistency (5 samples, majority vote). Record accuracy *and*
  tokens; find where each stops being worth it.
- **P6.2** — Build a "propose → self-critique → external-critique → revise" pipeline for
  a code function and measure how much each critique layer actually adds.

## Exercises
Seven at the end, from recall to a cost/accuracy design decision.

## Common mistakes this chapter inoculates against
- Bolting "let's think step by step" onto every prompt out of habit — including on a
  thinking-enabled model where it's redundant and just bloats output.
- Confusing *more visible reasoning* with *more correct answers* (Chapter 2's central
  caution, made concrete).
- Reaching for tree-of-thought or self-consistency — techniques that can 5–20× your
  token cost — on tasks a single CoT pass solves.
- Treating the model's own self-reflection as a substitute for an **independent**
  check when correctness genuinely matters.
- Asking for the "final answer only" on a hard reasoning task and wondering why
  accuracy dropped (you removed the model's scratchpad).

---

## 6.1 Chain-of-thought: the mechanism, and its modern status

**Chain-of-thought** prompting asks the model to produce intermediate reasoning steps
before its final answer — classically triggered by "Let's think step by step" or "Show
your work." Chapter 2 gave you the mechanism, and it's worth restating because it
explains *everything* about when CoT helps:

> A transformer does a fixed amount of computation per token. Intermediate reasoning
> tokens are **extra computation** the model gets to perform before committing to an
> answer, and later tokens can attend to earlier ones. CoT is a **scratchpad**.

That single fact predicts CoT's behavior:

- It **helps** on genuinely multi-step problems — arithmetic, logic puzzles, planning,
  multi-hop questions — where the model needs room to work.
- It **does nothing** (or hurts, via overthinking) on lookup, classification, and
  simple transforms, where there's no chain to build.

### The crucial 2026 update: CoT vs. adaptive thinking

Here is the thing most older tutorials get wrong today. When "think step by step" was
discovered, models had **no internal reasoning** — the only way to get a scratchpad
was to make the model write it into the visible answer. **Modern Claude models with
adaptive thinking already reason internally before answering** (Chapter 2). On those
models:

- Explicit "think step by step" is often **redundant** — the model is *already*
  thinking. You may just be adding output tokens (and sometimes inducing overthinking)
  for a gain the thinking channel already delivered.
- The right lever for "reason more" is usually the **`effort` dial**, not a magic
  phrase. Raising effort is the first-class, measured way to buy more reasoning;
  prompt incantations are the legacy workaround.

| Situation | Preferred tool in 2026 |
|---|---|
| Thinking-enabled model, hard problem | Raise **`effort`**; let adaptive thinking work |
| Thinking **off** / a model without it, hard problem | Explicit **CoT** in the prompt (you need the scratchpad) |
| You need the *reasoning visible* to users | **Summarized thinking** display (Ch. 2), not a CoT prompt trick |
| You want reasoning in a **parseable place** | Ask for `<reasoning>` then `<answer>` tags (Ch. 5), or keep thinking separate from a structured final answer |

So CoT isn't obsolete — it's **conditional**. It remains essential when thinking is
off (e.g. a latency path, a cheaper model, a route where you disabled it) or on models
that don't reason internally. When thinking is on, treat explicit CoT as a *targeted*
tool, not a default garnish.

> **BAD:** append "Let's think step by step." to every prompt reflexively.
> **GOOD:** raise `effort` on hard routes; use explicit CoT only where thinking is off.
> **PROFESSIONAL:** decide per route — thinking-on + tuned effort for hard reasoning;
> explicit CoT (in tags, so it's parseable) where you've deliberately disabled thinking
> for cost/latency and still need multi-step accuracy.

### Zero-shot CoT vs few-shot CoT

Two flavors, from Chapter 5's vocabulary:

- **Zero-shot CoT** — just instruct "reason step by step" (no example reasoning shown).
- **Few-shot CoT** — show worked examples *including their reasoning*, so the model
  mimics the reasoning *style* and rigor, not just the answer format. More expensive,
  but powerful when you need a *specific* method (e.g., "always check units", "verify
  each constraint") followed consistently.

---

## 6.2 Tree-of-thought, self-consistency, and deliberate prompting

CoT explores **one** reasoning path. Sometimes one path isn't enough — the first line
of reasoning goes down a dead end and the model, having committed early, can't recover
(Chapter 1: early tokens constrain later ones). The deliberate family attacks this by
**exploring multiple paths**.

```mermaid
flowchart TD
    Q[Hard problem] --> A[Path A]
    Q --> B[Path B]
    Q --> C[Path C]
    A --> AE{Evaluate}
    B --> BE{Evaluate}
    C --> CE{Evaluate}
    AE --> S[Select / vote / synthesize best]
    BE --> S
    CE --> S
    S --> ANS[Final answer]
```

### Self-consistency (the cheap, robust one)

Run the *same* CoT prompt **N times** with sampling (temperature > 0), then take the
**majority vote** over the final answers. The intuition: correct reasoning tends to
converge on the same answer through different paths, while errors scatter. It's simple,
needs no fancy prompting, and reliably lifts accuracy on math/logic.

- **Cost:** ~**N×** the tokens and calls (5 samples ≈ 5× the price of one CoT pass).
- **When:** discrete answers you can vote on (a number, a label, a yes/no), where
  correctness is worth several times the token cost.
- **When not:** open-ended generation (there's no "majority vote" on an essay), or
  cost-sensitive high-volume routes.

### Tree-of-thought (the powerful, expensive one)

ToT generalizes further: the model generates several candidate *intermediate* steps,
**evaluates** them ("which of these partial solutions looks most promising?"), prunes
weak branches, and expands strong ones — a deliberate search over a tree of reasoning
states. It shines on problems with **backtracking** structure (puzzles, planning,
constraint satisfaction) where committing to one path early is fatal.

- **Cost:** the highest of anything here — often **10–20×** a single pass, because you
  generate *and evaluate* many branches, sometimes over multiple rounds. In practice
  ToT is usually implemented as an **orchestration** (your code runs the generate/
  evaluate/prune loop across multiple calls), which pushes it toward Chapters 7 and 12
  (chaining and agents).
- **When:** genuinely hard search problems where a single CoT pass measurably fails and
  the answer is worth the spend.
- **When not:** almost everything else. ToT is a scalpel, not a default. Most teams
  never need full ToT; they need better CoT, higher effort, or self-consistency.

| Technique | Paths | Extra cost | Best for | Avoid when |
|---|---|---|---|---|
| **CoT** | 1 | ~1× (some extra output) | Multi-step reasoning, one good path | Simple lookup/classification |
| **Self-consistency** | N parallel | ~N× | Votable discrete answers | Open-ended output; tight budgets |
| **Tree-of-thought** | Many + eval | ~10–20× | Search/backtracking problems | Nearly everything else |

> **The escalation ladder.** Don't start at ToT. Start at zero-shot; if it fails, try
> CoT / raise effort; if it still fails on a *votable* answer, add self-consistency;
> reach for ToT only when a real, measured search problem defeats all of the above and
> the value justifies frontier-scale token spend.

---

## 6.3 Reflection, self-critique, and external critique

Chapter 2 introduced the four moves; here we make the critique layer operational,
because this is where correctness is won or lost.

**Reflection / self-critique** — after producing an answer, the model reviews *its
own* work in the *same* context: "Did I meet every constraint? Any bugs? Any missed
cases?" It's cheap (one extra pass) and genuinely helps catch surface errors. Its
ceiling, restated: **a model reflecting in the context that produced the answer shares
that context's blind spots.** It tends to *rationalize* its answer as much as *test*
it.

**External critique** — a **separate call**, ideally with **fresh context** and an
**adversarial** instruction ("assume there is at least one bug; find it"), reviews the
work. Because it doesn't share the original's assumptions, it catches errors self-
reflection structurally cannot. This is the principle behind real code review and the
adversarial-verification patterns in multi-agent systems (Chapter 20).

```mermaid
flowchart LR
    D[Draft answer] --> SR[Self-critique<br/>same context, cheap]
    SR --> R1[Revised v1]
    R1 --> EC[External critique<br/>fresh context, adversarial]
    EC --> R2[Revised v2]
    R2 --> V[Non-model verification<br/>tests / tools / ground truth]
```

The professional escalation for correctness:

1. **Self-critique** — cheap, catches obvious errors. Almost always worth one pass on
   important output.
2. **External critique** — a fresh, skeptical reviewer. Worth it when a mistake is
   expensive (production code, legal/medical, financial extraction).
3. **Non-model verification** — the strongest and cheapest-per-bug when available:
   run the tests, execute the code, check against ground-truth data, call a
   calculator. **Never let "the model reflected" substitute for "we ran the tests."**

Worked contrast, prompting for each:

```
SELF-CRITIQUE (same call, weaker):
  ...produce the function, then review your own code for bugs and fix them.

EXTERNAL CRITIQUE (separate call, stronger):
  System: You are a hostile code reviewer. The function below was written by someone
  else and is presumed to contain at least one bug. Find concrete failing inputs.
  Do not defend the code.
  <code>{{ draft }}</code>
```

The external prompt works precisely because it **removes the authorship bias** — the
reviewer has no ego investment in the draft and is instructed to attack it.

> **Cost/quality note.** Each critique layer is roughly one extra call (external
> critique ~2× total; add revision and you're ~3×). That's cheap insurance on high-
> stakes output and pure waste on a tweet. Match the number of critique layers to the
> *cost of being wrong*, not to a fixed template.

---

## 6.4 Decomposition: least-to-most and problem-splitting

Some problems are hard not because any single step is hard, but because there are
*many* steps and the model tries to do them all at once and drops some. The cure is
**decomposition**: break the problem into ordered sub-problems and solve them in
sequence, each building on the last.

**Least-to-most prompting** is the canonical form: first ask the model to *list the
sub-problems in dependency order*, then solve them one at a time, feeding each answer
forward. It's how you'd tutor a struggling student — and it works for the same reason
CoT does, but with **explicit structure** the model can't skip.

```
PROFESSIONAL (least-to-most):
  Step 1 — Decomposition: list the sub-questions we must answer, in order, to solve:
  "How many gift boxes can we ship before the holiday cutoff given [constraints]?"
  Do not solve them yet.

  [next call, feeding Step 1's list]
  Step 2 — Solve sub-question 1 only: ...
  Step 3 — Using the result, solve sub-question 2 ...
```

- **When:** multi-part problems, long derivations, tasks where the model "loses the
  thread" mid-answer, and anything you'll want to *inspect step-by-step*.
- **Advantage:** each step is simpler, more accurate, and independently checkable; you
  can cache and reuse early steps (Chapter 22).
- **Disadvantage / cost:** more calls and orchestration (this shades into *prompt
  chaining*, Chapter 7); more input tokens as you carry results forward.
- **When not:** a problem the model solves correctly in one CoT pass — decomposition
  then just adds latency and plumbing.

Decomposition also composes with everything above: you can run self-consistency on the
*hardest* sub-step only, or external critique on the *final* synthesis, spending your
token budget precisely where the risk is.

---

## 6.5 Choosing a technique: the decision framework

Put it together. Faced with a task that a plain prompt gets wrong, walk down this
ladder, stopping at the **cheapest rung that clears your accuracy bar**:

```mermaid
flowchart TD
    A[Plain prompt fails] --> B{Is thinking ON<br/>and effort tuned?}
    B -- no --> B1[Turn thinking on /<br/>raise effort first]
    B -- yes --> C{Multi-step reasoning<br/>needed?}
    C -- no --> C1[It's a prompt/spec problem,<br/>not a reasoning one - fix Ch.5]
    C -- yes --> D{Single path enough<br/>in testing?}
    D -- yes --> D1[CoT / adaptive thinking - done]
    D -- no --> E{Answer votable<br/>discrete?}
    E -- yes --> E1[Self-consistency, N samples]
    E -- no --> F{Search / backtracking<br/>structure?}
    F -- yes --> F1[Tree-of-thought orchestration]
    F -- no --> F2[Decompose - least-to-most]
    D1 --> G{Correctness high-stakes?}
    E1 --> G
    F1 --> G
    F2 --> G
    G -- yes --> H[Add external critique +<br/>non-model verification]
    G -- no --> I[Ship]
```

The through-line, one more time: **these techniques are ways to spend more compute to
buy accuracy.** Every rung down costs more tokens/latency. The engineering skill is not
knowing the fanciest technique — it's spending the *least* compute that hits the bar,
and *measuring* to know you did (Project P6.1; the eval discipline of Chapter 8).

### Token-cost summary

| Technique | Rough token multiplier | Buys you |
|---|---|---|
| Zero-shot | 1× | Baseline |
| CoT / adaptive thinking (high effort) | ~1–3× | Multi-step accuracy, one path |
| Few-shot CoT | +examples every call | A specific reasoning *method* |
| Self-consistency (N=5) | ~5× | Robustness on votable answers |
| Tree-of-thought | ~10–20× | Search/backtracking problems |
| + Self-critique | +~1× | Catches surface errors |
| + External critique + verify | +~1–2× | Catches deep/assumption errors |

---

## 6.6 Worked example: a constraint puzzle, four ways

Task: "Three services (A, B, C) must be deployed. B depends on A; C depends on both.
Each deploy takes 10 min and only two can run in parallel. Minimum total time?"

**BAD** — answer-only, no room to work: *"20 minutes."* (Often wrong; the model had no
scratchpad and guessed.)

**GOOD** — CoT / thinking on: the model reasons — A first (10), then B and (nothing
else ready) so B alone or wait; C needs A and B → after B. It works the dependency
graph and lands on **30 minutes** (A → B → C, strictly serial because each depends on
the prior). One good path suffices here.

**BETTER (if it were error-prone)** — self-consistency: sample 5 CoT runs; if 4 say 30
and 1 says 20, majority vote returns **30** and you've bought robustness for ~5× tokens.

**PROFESSIONAL (high-stakes)** — decompose + verify: (1) extract the dependency graph
as structured output (Chapter 5), (2) compute the critical path with an *actual tool*
(a few lines of code), not the model's arithmetic, (3) have the model explain the
result. The non-model step (3-line topological-sort/critical-path computation) is the
real guarantee — the LLM orchestrates and explains; the tool *verifies*. This is the
Chapter 2 lesson made concrete: reasoning is a signal; the tool is the proof.

Notice the arc: you climb the ladder only as the *cost of being wrong* rises. A blog
FAQ gets CoT; a deployment planner that pages the on-call team gets the verified
version.

---

## Summary

- **CoT is a scratchpad** — extra tokens = extra computation before committing. It
  helps on multi-step problems and does nothing on lookups.
- **On thinking-enabled 2026 models, explicit "think step by step" is often
  redundant** — the model already reasons internally. Prefer the **`effort` dial**;
  reserve explicit CoT for routes where thinking is off or the model lacks it, and put
  it in **tags** when you need it parseable.
- **Self-consistency** (N samples + majority vote, ~N× cost) robustly lifts accuracy on
  **votable** answers. **Tree-of-thought** (~10–20×) is a scalpel for genuine
  search/backtracking problems — rarely needed, usually orchestrated in code.
- **Self-critique < external critique < non-model verification** in strength. Self-
  reflection shares the original's blind spots; a fresh-context adversarial reviewer
  doesn't; running the tests is the real proof.
- **Decomposition / least-to-most** makes many-step problems tractable and inspectable,
  shading into prompt chaining (Chapter 7).
- The meta-skill is the **escalation ladder**: spend the *least* compute that clears
  your accuracy bar, and **measure** to prove it.

## Key takeaways
1. Reasoning techniques trade tokens for accuracy — climb the ladder only as far as the
   accuracy bar demands.
2. On modern models, tune `effort` before sprinkling "think step by step."
3. More visible reasoning ≠ more correct — verify high-stakes output outside the model.
4. Match critique layers (and their cost) to the cost of being wrong.

## Cheat sheet

| Situation | Move |
|---|---|
| Hard reasoning, thinking-enabled model | Raise **`effort`**; skip redundant CoT |
| Hard reasoning, thinking **off** | Explicit **CoT**, ideally in `<reasoning>` tags |
| Need a *specific* reasoning method followed | **Few-shot CoT** with worked reasoning |
| Discrete answer, needs robustness | **Self-consistency** (N samples, majority vote) |
| Search / backtracking / planning puzzle | **Tree-of-thought** (orchestrated) — last resort |
| Many-step problem, model drops steps | **Least-to-most** decomposition |
| Important output | Add **self-critique** pass |
| High-stakes correctness | **External** adversarial critique + **non-model** verification |
| Tempted to reach for ToT first | Don't — climb the ladder from the cheap end |

## Quiz (answers below)
1. Mechanically, why does CoT help on multi-step problems but not on classification?
2. Why is explicit "think step by step" often redundant on a 2026 thinking-enabled
   model, and what should you tune instead?
3. What is self-consistency, and what's its rough cost multiplier?
4. When is tree-of-thought justified, and why is it rarely the right first move?
5. Rank self-critique, external critique, and running the tests by strength, and say
   why external beats self.
6. What does least-to-most prompting do, and which later chapter does it shade into?

## Interview questions (what a strong answer covers)
1. **"Is chain-of-thought still necessary?"** — Conditional: redundant when internal
   adaptive thinking is on (tune `effort` instead); still essential when thinking is
   off or on models without it; the scratchpad mechanism explains both.
2. **"How would you raise accuracy on a hard math task, and what does each step
   cost?"** — Ladder: CoT/effort (~1–3×) → self-consistency (~N×) → decompose/verify;
   measure; stop at the cheapest rung that clears the bar.
3. **"Self-reflection vs external critique?"** — Same-context reflection shares blind
   spots and rationalizes; fresh-context adversarial critique removes authorship bias;
   strongest is non-model verification (tests/tools). Match layers to cost of error.
4. **"When would you use tree-of-thought, and when absolutely not?"** — Genuine
   search/backtracking problems where single-path CoT measurably fails and value
   justifies ~10–20× cost; not for anything a cheaper rung solves; usually orchestrated
   in code (Ch. 7/12).
5. **"Your reasoning-heavy prompt got *worse* on an easy task — why?"** — Overthinking:
   forcing reasoning where there's no chain to build; lower effort / drop explicit CoT;
   it's a prompt/spec problem, not a reasoning one.

## Practice exercises
1. **(Recall)** Give the token-cost multiplier and one ideal use for CoT, self-
   consistency, and ToT.
2. **(Judgment)** You're on a thinking-enabled model and about to add "let's think step
   by step" to a hard prompt. Argue for or against, and name the better lever.
3. **(Design)** Design a self-consistency wrapper for a numeric-answer task: how many
   samples, what temperature, how you vote, and how you'd know it's worth the cost.
4. **(Critique)** Write an *external* adversarial critique prompt for a SQL query and
   name one non-model verification you'd add.
5. **(Decomposition)** Take a multi-part word problem and write the least-to-most
   decomposition (sub-questions in dependency order) without solving it.
6. **(Cost)** A route gets +6% accuracy from N=5 self-consistency at 5× tokens on 500K
   calls/day. Sketch how you'd decide whether to ship it.
7. **(Escalation)** For each — FAQ answer, tax-form extractor, Sudoku solver — name the
   rung of the ladder you'd start at and why.

## Mini-project — "The reasoning ladder benchmark"
Take a 25-item benchmark of multi-step problems with known answers. Implement five
configurations: (1) zero-shot, (2) CoT, (3) CoT + self-consistency (N=5), (4) decompose
+ per-step solve, (5) draft + external critique + revise. For each, record **accuracy,
tokens/item, and latency**. Produce a single chart of accuracy vs. cost and write the
one-paragraph recommendation: *for this task, which rung is the efficient frontier?*
This is the exact experiment that turns "I feel like ToT is better" into "here's the
data" — and it plugs straight into the evaluation harness of Chapter 8.

---

### Quiz answers
1. CoT adds intermediate tokens = extra per-token computation the model can build on
   before answering; multi-step problems need that scratchpad, while classification has
   no chain to work through so the extra tokens buy nothing (and can cause overthinking).
2. Because adaptive thinking already reasons internally before answering, so the phrase
   duplicates work and may add output/overthinking; tune the **`effort`** dial instead.
3. Running the same CoT prompt N times with sampling and taking the majority vote over
   final answers; cost ~**N×**.
4. When a genuine search/backtracking problem measurably defeats single-path CoT (and
   cheaper rungs) and the value justifies ~10–20× tokens; it's rarely first because
   most tasks are solved more cheaply and ToT needs multi-call orchestration.
5. Self-critique < external critique < running the tests. External beats self because a
   fresh, adversarial reviewer doesn't share the original context's blind spots or
   authorship bias.
6. It splits a problem into dependency-ordered sub-problems solved in sequence, each
   feeding the next; it shades into **prompt chaining** (Chapter 7).

---

**Next:** Chapter 7 — *Context Engineering, Prompt Chaining & Large Projects*, where
decomposition graduates from a single clever prompt into an **architecture**: how to
route information between calls, manage a shrinking context budget, and orchestrate
many prompts into a reliable system.
