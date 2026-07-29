# Chapter 1 — Claude Architecture, Models & the Model Family

> **Part I — Claude Fundamentals · Chapter 1 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain, at an engineer's level of detail, what Claude *is* — a transformer-based
   large language model — and what that architecture does and does not guarantee.
2. Describe the full current Claude model family, their tiers, context windows, and
   relative price/performance, and **choose the right model for a given job**.
3. Read a model's real capabilities programmatically instead of trusting a
   hard-coded assumption.
4. Reason about the three levers that dominate every request — **model choice,
   thinking/effort, and context** — and their token-cost consequences.
5. Avoid the most common and expensive beginner mistakes in model selection.

## Prerequisites
- Comfort with basic prompting (you've talked to Claude and gotten useful output).
- Basic programming literacy (you can read Python or TypeScript).
- No machine-learning background required — we build the mental model from scratch.

## Estimated study time
- **Reading:** 60–75 minutes.
- **With the projects and exercises:** 2.5–3 hours.

## Practical projects in this chapter
- **P1.1** — Write a 20-line script that lists every model your account can see and
  prints its context window and capabilities.
- **P1.2** — Build a tiny "model router" that picks a model tier from a task
  description and justifies the choice.

## Exercises
Six exercises at the end, from recall to a design decision.

## Common mistakes this chapter will inoculate you against
- Treating "Claude" as one thing instead of a **family** with very different cost
  and capability profiles.
- Hard-coding a model ID and never revisiting it — then paying 5× for a task a
  cheaper tier handles.
- Assuming a bigger context window means you should *fill* it.
- Confusing "the model thought hard" with "the model is correct."

---

## 1.1 What Claude actually is (the honest mental model)

Claude is a family of **large language models (LLMs)** built by Anthropic. Under the
hood, each model is a **transformer** — a neural network trained on an enormous
corpus of text (and, for recent models, images) to do one deceptively simple thing:

> Given a sequence of tokens, predict a probability distribution over the next token.

Everything Claude appears to do — reasoning, writing code, summarizing a contract,
planning a multi-step task — emerges from repeatedly sampling the next token from
that distribution, feeding it back in, and predicting again. That's it. There is no
database of facts being queried, no symbolic logic engine, no hidden lookup table.

This single sentence is the most useful thing an engineer can internalize about
Claude, because **every strength and every failure mode follows from it**:

| Because Claude is a next-token predictor… | …you get this strength | …and this failure mode |
|---|---|---|
| It has absorbed patterns from vast text | Fluent language, code, translation, style | It can produce fluent, confident text that is **wrong** (hallucination) |
| It generalizes patterns rather than memorizing | Handles novel phrasings and tasks | It has **no ground-truth check** — plausibility ≠ truth |
| It predicts one token at a time, left to right | Streaming, incremental output | Early tokens constrain later ones; a bad start can derail an answer |
| It only "knows" what's in its context + training | Fast, self-contained | It doesn't know *today's* facts unless you give them (training cutoff) |

### Tokens: the unit of everything

A **token** is a chunk of text — often a word, a word-piece, or a punctuation mark.
As a rough rule for English prose, **1 token ≈ 0.75 words**, i.e. ~1.3 tokens per
word. But this is only a rule of thumb:

- Code, JSON, and non-English text tokenize *less* efficiently (more tokens per
  character), sometimes dramatically so.
- Different model generations use **different tokenizers**. The same paragraph can
  count as a different number of tokens on two different Claude models, which
  matters when you budget context or estimate cost.

**Never estimate Claude tokens with OpenAI's `tiktoken`** — it is the wrong
tokenizer and undercounts by 15–20% on prose and far more on code. When you need an
accurate count, use the token-counting endpoint (`POST /v1/messages/count_tokens`)
with the *same model ID* you'll run inference on. We cover this in depth in
Chapter 22 (Token Optimization).

> **Why an engineer should care about tokens now, not later:** tokens are the unit
> of billing, the unit of the context window, and the unit of rate limits. Almost
> every cost, latency, and capacity decision in this book is, underneath, a decision
> about tokens.

### Context window: the model's working memory

The **context window** is the maximum number of tokens a single request can span —
your system prompt, the conversation history, any documents you paste, the tool
definitions, *and* the model's output all share this budget. Current top-tier Claude
models offer a **1 million token** context window; the smaller/faster tier offers
200K. That is a lot — roughly a large codebase or several books — but it is not
infinite, it is not free (you pay per token in it), and, as we'll see repeatedly, a
**full context window is not the same as an effective one**.

### The training cutoff and why Claude "doesn't know" recent events

Each model is trained on data up to a certain point in time — its **knowledge
cutoff**. Ask about something after that date and the model must either say it
doesn't know, or (worse) guess. This is why **tool use** and **retrieval** (Chapters
11 and 20) exist: to give the model fresh, ground-truth information at request time
rather than relying on frozen training knowledge.

---

## 1.2 Anatomy of a request (what happens when you "ask Claude")

Every interaction, whether through the API, Claude Code, or the chat UI, resolves to
a single API operation: `POST /v1/messages`. Understanding its shape now will pay off
in every later chapter.

```mermaid
flowchart LR
    A[Your inputs] --> B[Render into one prompt]
    B --> C[Model: predict tokens]
    C --> D[Stream tokens back]
    D --> E{Tool call<br/>requested?}
    E -- no --> F[Final answer]
    E -- yes --> G[Your code runs tool]
    G --> B
```

The inputs to that single endpoint, in the order the model sees them:

1. **`tools`** — definitions of functions the model may ask you to call (optional).
2. **`system`** — the system prompt: durable instructions, role, constraints.
3. **`messages`** — the alternating `user`/`assistant` conversation history, ending
   with the newest user turn.

The model reads all of that as one long token sequence and generates a response. If
the response asks to use a tool, *your* code executes it and sends the result back as
a new turn — that loop is the essence of agents (Chapter 12). If not, you get a final
message with a `stop_reason` telling you *why* it stopped (`end_turn`, `max_tokens`,
`tool_use`, `refusal`, …).

That ordering — `tools → system → messages` — is not trivia. It's the foundation of
**prompt caching** (Chapter 22): stable content goes first so it can be cached;
volatile content goes last. Keep it in the back of your mind.

---

## 1.3 The Claude model family (current, early 2026)

Anthropic ships Claude as a **family**, organized into tiers that trade intelligence
against speed and cost. Treating them as interchangeable is the single most common —
and most expensive — beginner mistake.

> ⚠️ **Currency warning.** The table below reflects the model lineup and list prices
> as of **early 2026**. Model IDs and prices change; treat this as a snapshot and
> confirm against the live model catalog or the `GET /v1/models` API before you build
> billing or capacity assumptions on it.

### The tiers, conceptually

- **Frontier tier** — the most capable, most expensive models, for the hardest
  reasoning and long-horizon autonomous work. *Claude Fable 5* sits here as
  Anthropic's most capable widely released model.
- **Opus tier** — the flagship general-purpose high-intelligence line (*Opus 4.8*
  current, with 4.7/4.6 still available). State-of-the-art agentic and knowledge
  work at a lower price than the frontier tier.
- **Sonnet tier** — the balanced workhorse (*Sonnet 5* current): near-Opus quality
  on many coding and agentic tasks at a fraction of the cost. This is where a huge
  share of production traffic should live.
- **Haiku tier** — the fast, cheap tier (*Haiku 4.5*) for high-volume, latency-
  sensitive, or simpler tasks (classification, extraction, routing).

### Snapshot table (early 2026)

| Model | Model ID | Context | Max output | Input $/1M | Output $/1M | Best for |
|---|---|---|---|---|---|---|
| Claude Fable 5 | `claude-fable-5` | 1M | 128K | $10 | $50 | The hardest reasoning & longest-horizon agentic work |
| Claude Opus 4.8 | `claude-opus-4-8` | 1M | 128K | $5 | $25 | Flagship: agentic coding, knowledge work, memory |
| Claude Opus 4.7 | `claude-opus-4-7` | 1M | 128K | $5 | $25 | Previous-gen Opus; still strong & available |
| Claude Sonnet 5 | `claude-sonnet-5` | 1M | 128K | $3* | $15* | Balanced workhorse; most production traffic |
| Claude Sonnet 4.6 | `claude-sonnet-4-6` | 1M | 128K | $3 | $15 | Previous-gen balanced tier |
| Claude Haiku 4.5 | `claude-haiku-4-5` | 200K | 64K | $1 | $5 | Fast, cheap, high-volume, simple tasks |

\* Sonnet 5 had an introductory price ($2/$10 per 1M) running through 2026-08-31 at
the time of writing; confirm current pricing.

A few structural facts worth committing to memory:

- **Context windows are large across the board (1M on the top tiers, 200K on
  Haiku).** The size difference between tiers is now mostly about *intelligence and
  price*, not about how much you can fit.
- **Output is capped separately** from the context window (e.g. 128K max output).
  For large outputs you must **stream** the response, or you'll hit HTTP timeouts.
- **Price scales steeply with tier.** Output tokens cost ~5× input tokens, and the
  frontier tier costs ~10× Haiku. This is why "which model?" is a cost decision as
  much as a quality one.

### Choosing a model: a decision framework

Don't pick by reflex. Ask four questions (we return to this framework throughout the
book):

```mermaid
flowchart TD
    A[New task] --> B{Is it simple &<br/>high-volume?<br/>classify / extract / route}
    B -- yes --> H[Haiku 4.5]
    B -- no --> C{Does Sonnet handle it<br/>well in testing?}
    C -- yes --> S[Sonnet 5 — default workhorse]
    C -- no --> D{Long-horizon, autonomous,<br/>or hardest reasoning?}
    D -- no --> O[Opus 4.8]
    D -- yes --> F[Fable 5 — only if the value<br/>justifies frontier price]
```

**The professional's default is not "use the best model."** It is: *start at the
cheapest tier that plausibly works, measure, and move up only when quality demands
it.* Reaching for Fable 5 or Opus on a task Sonnet handles is how teams accidentally
5–10× their inference bill. Conversely, forcing Haiku onto a genuinely hard reasoning
task produces confident garbage that costs more to clean up than the model saved.

> **Rule of thumb:** *Model choice is a per-route decision, not a per-app decision.*
> A single product often uses Haiku for routing, Sonnet for the main workload, and
> Opus for a few hard sub-tasks — all in the same request pipeline.

---

## 1.4 The three levers on every request

Once you've chosen a model, three dials dominate quality, latency, and cost. You will
touch these constantly.

### Lever 1 — Model tier (covered above)
The coarsest, highest-impact lever. Sets the price floor and the capability ceiling.

### Lever 2 — Thinking and effort (how hard the model works)

Modern Claude models can do **internal reasoning** ("thinking") before they answer.
The current mechanism is **adaptive thinking**: rather than you specifying a fixed
"thinking budget," the model decides how much to think based on the task. You express
your *intent* through an **effort** dial — coarsely, `low` / `medium` / `high` /
`xhigh` / `max` — which trades thoroughness against token spend and latency.

Key practical points (mechanics and code come in Chapter 2 and Chapter 11):

- More thinking generally means **better answers on hard problems** — and **more
  tokens billed and higher latency**. It is not free.
- On easy tasks, high effort is wasted money and can even cause "overthinking."
- The older idea of a fixed numeric "thinking budget" (`budget_tokens`) is
  **deprecated on current models** and rejected outright on the newest ones — adaptive
  thinking plus `effort` replaces it. If you read older tutorials that set
  `budget_tokens`, treat that as out of date.

> **Mental model:** *thinking is compute you rent per request.* Spend it where the
> problem is genuinely hard; don't spend it classifying support tickets.

### Lever 3 — Context (what the model can see)

What you put in the window — instructions, examples, documents, tool results,
conversation history — shapes the answer more than almost anything else. But context
has a subtle cost curve:

- Every token in context is a token you **pay for** and a token the model must
  **attend to**.
- Beyond a point, *more* context can **hurt** — burying the relevant signal in noise,
  a phenomenon sometimes called "context rot" or "lost in the middle."
- The discipline of putting *the right* information — not the *most* information — in
  context is called **context engineering**, and it's important enough that Chapter 7
  is devoted to it.

The interplay of these three levers is the through-line of this entire book. Almost
every advanced technique — RAG, prompt caching, multi-agent decomposition, compaction
— is ultimately a smarter way to pull one of these three levers.

---

## 1.5 Don't trust your memory — query capabilities at runtime

Model specs (context window, max output, whether it supports vision or a given
effort level) change as new models ship. Hard-coding "Opus has a 1M window" into your
app's logic is a latent bug. The professional habit is to **ask the platform**:

- The **Models API** (`GET /v1/models` and `GET /v1/models/{id}`) returns each
  model's `max_input_tokens` (the context window), `max_tokens` (the output cap), and
  a `capabilities` tree you can inspect for features like vision, thinking modes, and
  effort levels.

You'll build a script that does exactly this in Project P1.1 below. The mindset it
instills — *verify current capability, don't assume* — is one you'll use for the
life of the platform.

---

## 1.6 Worked example: choosing a model for three real tasks

Let's apply the framework to concrete jobs.

**Task A — "Classify 500,000 incoming support emails per day into 12 categories."**
High volume, low per-item difficulty, latency-sensitive, cost-dominant. → **Haiku
4.5**, low effort, tight `max_tokens`. Using Opus here would multiply the bill by
~5–10× for no quality gain the task can use.

**Task B — "Build a chat feature that answers questions over our product docs."**
Moderate difficulty, interactive, quality matters but so does cost at scale. →
**Sonnet 5** as the default; measure. Add retrieval (Chapter 20) so the model sees
the right docs. Only escalate specific hard queries to Opus if evaluation shows
Sonnet failing.

**Task C — "An autonomous agent that refactors a large legacy service overnight,
unattended."** Long-horizon, autonomous, high value, expensive if wrong. → **Opus
4.8** at high/`xhigh` effort, with a well-specified goal up front. Consider **Fable
5** only if Opus proves insufficient and the outcome justifies frontier pricing.

Notice that a *single* company might run all three simultaneously. "Which Claude?" is
never one answer.

---

## Summary

- Claude is a **family of transformer-based next-token predictors**. Every strength
  (fluency, generalization, code) and every failure (hallucination, no ground truth)
  follows from that one mechanism.
- **Tokens** are the unit of context, cost, and rate limits. Use the model's own
  token counter; never `tiktoken`.
- The family spans **Fable 5 → Opus → Sonnet → Haiku**, trading intelligence for
  speed and cost. Top tiers have **1M-token** context; Haiku has 200K. Prices scale
  steeply with tier.
- Model choice is a **per-route decision**: start cheap, measure, escalate only when
  quality demands it.
- Every request is governed by three levers — **model, thinking/effort, and
  context** — and each has a real token cost.
- **Query capabilities at runtime** with the Models API rather than hard-coding them.

## Key takeaways
1. Plausible ≠ true. The architecture guarantees fluency, not correctness.
2. There is no single "Claude." Match the tier to the task.
3. Bigger context is a capacity, not an instruction to fill it.
4. Thinking and context are compute you rent — spend them where the problem is hard.

## Cheat sheet

| You want… | Reach for… |
|---|---|
| High-volume, simple, cheap, fast | **Haiku 4.5**, low effort |
| The balanced default for most work | **Sonnet 5** |
| Flagship agentic/coding/knowledge work | **Opus 4.8** |
| The hardest reasoning / longest-horizon autonomy | **Fable 5** (only if value justifies price) |
| An accurate token count | `POST /v1/messages/count_tokens` (same model ID) |
| A model's real context/output/capabilities | `GET /v1/models/{id}` |
| Big output without timeouts | **Stream** the response |
| To control how hard the model works | `output_config.effort` (`low`→`max`) + adaptive thinking |

## Quiz (answers below)
1. In one sentence, what does a Claude model fundamentally compute?
2. Why can Claude produce confident, fluent text that is factually wrong?
3. Roughly how many tokens is 1,000 words of English prose? Why is that only a rough
   figure?
4. Which shares the context window with your input: the tool definitions, the system
   prompt, the history, *and* what else?
5. Your task is classifying millions of short messages. Which tier and why?
6. Why is hard-coding "the context window is 1M tokens" a latent bug?

## Interview questions (with what a strong answer covers)
1. **"Walk me through what happens when you call the Claude API."** — The single
   `/v1/messages` endpoint; `tools → system → messages` ordering; token generation;
   `stop_reason`; the tool-use loop.
2. **"How do you choose which Claude model to use?"** — Per-route, not per-app;
   start cheap and escalate on measured need; the four questions (volume/simplicity,
   Sonnet-sufficiency, long-horizon/hardness, value vs. price).
3. **"What's the difference between the context window and the max output?"** — Two
   separate limits; input+output share the window; output has its own cap; large
   output needs streaming.
4. **"Why not always use the most powerful model?"** — Cost scales steeply (~5–10×);
   overthinking; no quality gain on tasks that don't need it; latency.
5. **"How would you get the current capabilities of a model in code?"** — Models
   API, inspect `max_input_tokens` / `max_tokens` / `capabilities`; never hard-code.

## Practice exercises
1. **(Recall)** List the four tiers from cheapest to most capable and name a current
   model in each.
2. **(Reasoning)** Explain, using the next-token-prediction mechanism, *why*
   retrieval/tool-use is necessary for questions about recent events.
3. **(Estimation)** A prompt is 4,000 words of English plus a 2,000-line code file.
   Explain why you can't confidently state the token count from words alone, and what
   you'd do instead.
4. **(Design)** Sketch a model-routing policy for an app with: intent detection,
   a main Q&A workload, and an occasional "deep analysis" mode.
5. **(Trade-off)** You raise effort from `low` to `high` and quality improves 10% but
   cost triples. How do you decide whether to ship it?
6. **(Judgment)** A teammate says "we should put our entire 900-page manual in the
   context window on every request so Claude always has full information." Give two
   reasons this may be a bad idea and one situation where it's defensible.

## Mini-project — "Model Router"
Build a small function `choose_model(task: str) -> dict` that:
- Takes a natural-language task description.
- Returns a chosen model ID, an effort level, and a one-sentence justification.
- Encodes the decision framework from §1.3 (volume/simplicity → Haiku; default →
  Sonnet; hard/long-horizon → Opus/Fable).
Then, as a stretch, have it call the Models API to confirm the chosen model exists
and print its context window. (This becomes the seed of the real router you'll build
in Part XII.)

---

### Quiz answers
1. A probability distribution over the next token, given the preceding tokens.
2. It optimizes for *plausible continuations* of text, with no built-in ground-truth
   check — fluency and truth are separate properties.
3. ~1,300 tokens (≈1.3 tokens/word), but tokenization varies by content (code and
   non-English cost more) and by the model's tokenizer, so use the token-counting API.
4. The model's **own output** — input and output share the window.
5. **Haiku 4.5** — high volume + low per-item difficulty + latency/cost sensitivity;
   higher tiers add cost without usable quality gains for the task.
6. Specs change as models ship; a hard-coded window becomes wrong on a new model. Use
   the Models API so the value is always current.

---

**Next:** Chapter 2 — *Reasoning, Thinking Models, Planning & Reflection*, where we
go deep on adaptive thinking, the `effort` dial, how the model plans and self-corrects,
and how to spend reasoning tokens where they actually pay off.
