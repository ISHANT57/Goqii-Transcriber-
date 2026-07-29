# Chapter 22 — Token Optimization & Cost Engineering

> **Part IX — Cost & Efficiency · Chapter 22 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Reason about **tokens** precisely — what they are, why they're the unit of cost, and
   how to **count them accurately** (and why `tiktoken` is the wrong tool).
2. Use **prompt caching** correctly: the **prefix-match rule**, breakpoint placement,
   the **silent invalidators** that quietly destroy your hit rate, and the economics
   (write vs read cost, break-even).
3. Distinguish **compaction** (server-side summarization) from **context editing**
   (pruning old tool results/thinking), and know when to use each.
4. Cut a workload's cost with the full toolkit — **cheaper-model routing, the effort
   dial, prompt reuse, the Batch API** — and long-context strategies for huge codebases
   and long conversations.
5. Build a **cost model** and an **ROI/break-even calculation** so optimization is a
   measured decision, not a guess.

## Prerequisites
- Chapters 1–2 (tokens, the three levers, effort) and Chapter 21 (rate limits, caching
  layers, observability).

## Estimated study time
- **Reading:** 70–85 minutes. **With the project and exercises:** ~3.5 hours.

## Practical projects
- **P22.1** — Instrument a real prompt: count tokens with the official endpoint, add a
  cache breakpoint, and prove the hit via `usage.cache_read_input_tokens`.
- **P22.2** — Take a workload and cut its cost ≥50% using the decision flow in §22.9,
  documenting the before/after cost model and the quality check that guards it.

## Exercises
Six, from recall to a full cost-model design.

## Common mistakes this chapter inoculates against
- Estimating Claude tokens with `tiktoken` or a words×1.3 guess and budgeting on it.
- Putting a timestamp, UUID, or per-user ID **in the cached prefix** and silently
  invalidating the cache on every request.
- Believing "caching is on" without checking `cache_read_input_tokens`.
- Confusing **compaction** (summarize) with **context editing** (prune).
- Optimizing tokens while quietly degrading quality, with no eval to catch it.
- Turning `effort` up everywhere and calling it "better."

---

## 22.1 Tokens, revisited as a cost unit

From Chapter 1: a **token** is a chunk of text (~0.75 words of English prose, but code,
JSON, and non-English text tokenize *less* efficiently). Here we treat tokens as the
**unit of money**. Two facts dominate every calculation:

- **Output tokens cost ~5× input tokens.** (Early-2026 example: Sonnet 5 at $3 in /
  $15 out per 1M.) Generating is far more expensive than reading. Cutting output length
  often saves more than cutting input.
- **Cached input reads cost ~0.1× normal input** (see §22.3). A cached prefix is nearly
  free to re-read.

| Model (early-2026 snapshot) | Model ID | Input $/1M | Output $/1M |
|---|---|---|---|
| Claude Fable 5 | `claude-fable-5` | $10 | $50 |
| Claude Opus 4.8 | `claude-opus-4-8` | $5 | $25 |
| Claude Sonnet 5 | `claude-sonnet-5` | $3* | $15* |
| Claude Haiku 4.5 | `claude-haiku-4-5` | $1 | $5 |

\* Sonnet 5 introductory pricing ($2/$10) ran through 2026-08-31 at the time of writing;
prices are approximate and dated — always confirm live.

The whole discipline reduces to four moves: **send fewer input tokens, generate fewer
output tokens, make the tokens you re-send cheap (caching), and run tokens on the
cheapest model that succeeds.**

---

## 22.2 Counting tokens accurately

You cannot optimize what you can't measure, and **you must not guess**.

- **Use the model's own counter:** `POST /v1/messages/count_tokens` with the **same
  model ID** you'll run inference on. It returns the exact `input_tokens` for your
  tools + system + messages, before you spend a cent generating.
- **Never use OpenAI's `tiktoken`.** It's a different tokenizer; it undercounts Claude
  prose by ~15–20% and far more on code. Budgeting on it silently overruns context and
  cost.
- **Read `usage` on every response** (Chapter 21): `input_tokens`, `output_tokens`,
  `cache_read_input_tokens`, `cache_creation_input_tokens`. This is ground truth for
  what you were actually billed.

```python
n = client.messages.count_tokens(
    model="claude-sonnet-5", system=SYSTEM, messages=MSGS, tools=TOOLS
).input_tokens
# budget the request against `n` BEFORE calling — same tokenizer, exact count
```

---

## 22.3 Prompt caching in depth

Prompt caching is the highest-leverage cost lever for any workload with a **large,
stable prefix** — a long system prompt, a tool schema, a document, a few-shot block, a
codebase snapshot — reused across requests.

### The prefix-match rule (the one rule to internalize)

The cache matches on an **exact prefix of bytes**. The provider caches the request up
to a **breakpoint** and, on the next request, reuses it *only if every byte from the
start up to that point is identical*.

> **A single changed byte anywhere in the prefix invalidates the cache for everything
> from that byte onward.** There is no "fuzzy" or middle-of-prompt caching.

This is why the render order from Chapter 1 — **`tools → system → messages`** — is
load-bearing: put the **most stable content first**, the **most volatile last**. Stable
tools and system prompt at the front stay cached; the volatile newest user turn at the
end sits *after* the breakpoint and doesn't disturb the cached region.

```mermaid
flowchart LR
    subgraph Prefix cached
      T[tools<br/>stable] --> S[system<br/>stable] --> D[docs / few-shot<br/>stable]
    end
    D --> BP((cache<br/>breakpoint))
    BP --> H[old messages<br/>semi-stable]
    H --> V[newest user turn<br/>volatile]
```

### Breakpoint placement

You mark up to a few **cache breakpoints** (`cache_control` on a content block). Place a
breakpoint at the **end of the largest stable region** you expect to reuse. Common
pattern: one breakpoint after the tools+system block, another after a large injected
document or conversation prefix. Everything before a breakpoint is cached as a unit.

### Silent invalidators — the bugs that quietly cost you money

These destroy your hit rate without any error. Hunt them:

| Invalidator | Why it breaks the prefix | Fix |
|---|---|---|
| `datetime.now()` / "today is…" in the system prompt | Changes every request | Move volatile time to the *end*, after the breakpoint, or drop it |
| A **UUID** or request ID in the prefix | Unique per call | Keep IDs out of the cached region |
| **Per-user** name/ID early in the prompt | Unique per user → per-user cache only | Put user-specific data after the breakpoint |
| **Unsorted JSON** keys (tools, context) | Serialization order flips bytes | Serialize with **sorted, stable** key order |
| Trailing whitespace / formatting churn | Byte-level change | Normalize/canonicalize the prefix |

**Verify, don't assume:** after adding caching, confirm `usage.cache_read_input_tokens`
is non-zero on the second+ request. If it's always 0, a silent invalidator is in your
prefix. This is the single most common "we turned on caching but the bill didn't move"
bug.

### The economics

- **Cache write:** ~**1.25×** input price for a 5-minute TTL, ~**2×** for a 1-hour TTL.
  You pay a premium the *first* time to store the prefix.
- **Cache read:** ~**0.1×** input price. Nearly free thereafter.
- **Break-even:** roughly **2 requests** for the 5-minute TTL (~**3** for the 1-hour
  TTL). Past that, caching is pure savings — and it also **cuts TTFT** (the model skips
  re-processing the prefix), so it's a latency win too.

> **When *not* to cache:** a prefix used only once (you pay the write premium for
> nothing), or a prefix that genuinely changes every request (it can never hit). Caching
> rewards **reuse of stable bytes**; if there's no reuse, skip it.

---

## 22.4 Compaction vs context editing

Both fight the same enemy — a conversation or agent run that grows toward the context
limit and gets expensive and lossy — but they are **different mechanisms**, and the
distinction is exam-worthy.

| | **Compaction** | **Context editing** |
|---|---|---|
| What it does | **Summarizes** old history into a compact synopsis near the limit | **Prunes** old tool results / thinking blocks outright |
| Data fate | Old turns *condensed* into a summary (kept in gist) | Old content *removed* from context (gone) |
| Best for | Long **conversations** where the thread's meaning must persist | Long **agent runs** where stale tool outputs are just noise |
| Risk | Summary loses detail the model later needs | Pruning removes something still relevant |
| Status | Beta, server-side | Beta |

**Rule of thumb:** *summarize what still matters in gist; prune what's now pure noise.*
A support conversation should be **compacted** (you need the gist of what was discussed).
An agent that ran 40 file-read tool calls should have those stale results **context-
edited** away — the model doesn't need the full text of a file it read 30 steps ago.
Both keep you under the context ceiling and cut per-request input cost dramatically on
long runs.

---

## 22.5 Prompt reuse and cheaper-model routing

**Prompt reuse.** Design prompts so the stable scaffolding (system, tools, instructions,
few-shot) is *identical across calls* — this is what makes prompt caching possible and
also reduces the variety you have to test and maintain. Parameterize only the volatile
tail.

**Cheaper-model routing** (from Chapter 1's per-route principle) is often the single
biggest cost win. Don't run one model for everything:

- **Route by difficulty.** Use **Haiku** for classification, extraction, routing, and
  simple rewrites; **Sonnet** for the main workload; **Opus/Fable** only for the hard
  sub-tasks that measurably need them.
- **Two-pass / draft-then-escalate.** Draft with a cheap model; escalate to a stronger
  one only when a check flags the draft as insufficient.
- **Cheap models for subagent grunt-work.** In a multi-agent system, the orchestrator
  can be strong while the many parallel workers run on Haiku.

A workload that blindly runs Opus can often drop **5–10×** in cost by moving the bulk to
Sonnet or Haiku, with the model tier chosen *per route* and validated by an eval.

---

## 22.6 The effort dial as a cost lever

From Chapter 2: `effort` (`low`→`max`) trades quality against **output+thinking tokens**
— the expensive ones. Its cost impact is large and its quality impact is **non-monotonic**
(more is not always better; easy tasks *overthink*).

- **Turn effort down** on simple, high-volume, latency-sensitive routes and on
  subagents. This can cut a route's token spend substantially with no usable quality
  loss.
- **Turn effort up** only where a measured quality gain justifies the token cost.
- Always **pair an effort change with an eval** — the whole point is to spend tokens
  only where they buy quality.

> **Cost intuition:** raising effort on a 2M-requests/day route can quietly dominate the
> entire bill, because it multiplies the *output* tokens (~5× input price). Effort is a
> per-route dial, never a global default.

---

## 22.7 The Batch API for async work

If a workload **doesn't need an immediate answer**, the Batch API is often the biggest
lever of all:

- **~50% cheaper** on both input and output tokens.
- **Separate, much higher rate limits** — it doesn't compete with your real-time
  ITPM/OTPM budget.
- **~24h** turnaround (usually far faster); you submit a batch and collect results.

Ideal for: nightly document processing, bulk classification/enrichment, evals, dataset
generation, backfills. **Rule:** *anything offline and bulk should default to Batch* —
you halve the cost and stop starving your interactive traffic of rate-limit headroom.

---

## 22.8 Long conversations and large codebases

Two common "the context is huge" situations, with distinct playbooks.

**Long conversations.**
- **Compact** old turns (§22.4) into a running summary; don't replay the full transcript
  every request.
- Cache the stable prefix (system + tools) so only the volatile tail is full-price.
- Consider periodically **restarting** with a summary as the new system context.

**Large codebases.**
- **Don't dump the whole repo** into context. Use **retrieval** (Chapter 20) to pull
  only the files relevant to the task — this cuts input tokens *and* improves quality
  (less "lost in the middle"). More context is not more signal.
- Cache a stable **repo snapshot / architecture summary** as a cached prefix if many
  requests share it.
- **Context-edit** stale file reads out of a long agent run (§22.4).
- Prefer **summaries and symbol maps** over raw file contents where the model only needs
  structure.

> The master principle from Chapter 1 returns: **a full context window is not an
> effective one.** The cheapest token is the one you never send; the second cheapest is
> the one you send cached.

---

## 22.9 A decision flow: "how do I cut this workload's cost?"

```mermaid
flowchart TD
    A[Workload too expensive] --> B{Needs an<br/>immediate answer?}
    B -- no --> BATCH[Use Batch API<br/>~50% cheaper]
    B -- yes --> C{Large stable<br/>prefix reused?}
    C -- yes --> CACHE[Add prompt caching<br/>stable-first · verify cache_read]
    C -- no --> D{Running a bigger<br/>model than needed?}
    CACHE --> D
    D -- yes --> ROUTE[Route cheaper:<br/>Haiku/Sonnet per route]
    D -- no --> E{Effort higher than<br/>quality requires?}
    ROUTE --> E
    E -- yes --> EFFORT[Lower effort<br/>+ eval to confirm]
    E -- no --> F{Context bloated?<br/>long convo / whole repo}
    EFFORT --> F
    F -- yes --> CTX[Compact / context-edit /<br/>retrieve instead of dump]
    F -- no --> G{Output longer<br/>than needed?}
    CTX --> G
    G -- yes --> OUT[Shorten output:<br/>tighter max_tokens · terser format]
    G -- no --> DONE[Measure & ship<br/>with quality guard]
    OUT --> DONE
```

Apply the branches roughly in order of leverage — Batch and caching usually beat
micro-tuning `max_tokens` — but **always gate the final change behind an eval** so you
don't save money by shipping worse answers.

---

## 22.10 Worked example: a cost model with an ROI calculation

Suppose a FAQ-answering service handles **1,000,000 requests/day**. Each request today:
a **4,000-token** prompt (a big stable system + tool block plus a short question) and a
**400-token** answer, all on **Sonnet 5** ($3 in / $15 out per 1M).

**Baseline daily cost:**

```
input : 1,000,000 × 4,000 tok × $3 /1M  = $12,000
output: 1,000,000 ×   400 tok × $15/1M  =  $6,000
                                  total  = $18,000 / day
```

Now apply the toolkit. Assume **3,500 of the 4,000 input tokens are a stable prefix**
(system + tools) that we cache, and that routing analysis shows **60% of questions are
simple** and answer identically well on **Haiku**.

*Illustrative* per-request numbers (label them clearly — measure your own):

| Optimization | Effect (illustrative) |
|---|---|
| Prompt cache the 3,500-token prefix | Those tokens read at ~0.1× → ~$0.30/1M effective |
| Route 60% of traffic to Haiku ($1/$5) | Cheaper input & output on that slice |
| Response-cache exact-duplicate FAQs (say 15% hit) | Those requests cost **$0** |

**Post-optimization estimate** (illustrative arithmetic, cache-write premium amortized
away over millions of reuses):

```
Cached prefix input: 3,500 tok × ~$0.30/1M (blended) ≈ $0.00105 /req
Volatile input (500 tok): Haiku 60% + Sonnet 40% blended ≈ $0.0009 /req
Output (400 tok): blended Haiku/Sonnet ≈ $0.005 /req
Per-request ≈ $0.0070  → ×1,000,000 = $7,000/day of *served* traffic
Minus 15% response-cache hits (never call model): ≈ $5,950/day
```

That's roughly **$18,000 → ~$6,000/day**, about a **3× reduction** — *illustrative,* but
representative of what stacking caching + routing + response-cache achieves on FAQ-shaped
traffic.

**ROI / break-even on the engineering.** Suppose implementing this takes **5 engineer-
days** at a loaded **$1,000/day** = **$5,000** one-time. Daily saving ≈ **$12,000**.

```
Break-even ≈ $5,000 / $12,000 per day  ≈ 0.42 days (~10 hours)
```

The optimization pays for itself in **under a day** and saves ~**$4.4M/year**. That is
why cost engineering is worth doing *deliberately and measured* — but note the discipline:
the whole thing is only valid **if an eval confirms the cheaper routes didn't degrade
answer quality**. A cost win that ships worse answers is a loss you can't see on the bill.

> **How to benchmark honestly (methodology, not invented numbers):** take a fixed,
> representative eval set; run baseline and optimized configs; record **cost/request,
> p50/p95 latency, and a quality score** (human rating or an LLM-judge against a rubric)
> for each; only ship a change that holds quality within your threshold. Every number in
> the table above is illustrative — your real figures come from *your* eval on *your*
> traffic.

---

## Summary

- Tokens are the **unit of money**: output ~**5×** input, cached reads ~**0.1×** input.
  Count with `count_tokens` on the **same model**; **never `tiktoken`**.
- **Prompt caching** matches an **exact byte prefix** to a breakpoint — one changed byte
  invalidates everything after it. Order **tools→system→messages**, stable first,
  volatile last. Hunt **silent invalidators** (datetime, UUIDs, per-user IDs, unsorted
  JSON) and **verify with `cache_read_input_tokens`**. Writes cost ~1.25–2×, reads ~0.1×;
  break-even ~2–3 requests.
- **Compaction summarizes; context editing prunes.** Summarize what matters in gist;
  prune pure noise.
- Cut cost with **cheaper-model routing** (per route, 5–10× possible), the **effort
  dial** (down on simple/high-volume, non-monotonic), **prompt reuse**, and the **Batch
  API** (~50% off, higher limits) for anything offline.
- For huge contexts, **retrieve don't dump**, compact/prune, and cache stable snapshots.
  A full window is not an effective one.
- Build a **cost model** and an **ROI/break-even** — and gate every optimization behind
  an **eval** so you never save money by degrading quality.

## Key takeaways
1. The cheapest token is the one you never send; the next cheapest is one you send cached.
2. Prompt caching lives or dies on the prefix-match rule — verify `cache_read`, always.
3. Route per task and dial effort per route; both are non-global decisions.
4. Every cost win must pass a quality eval or it isn't a win.

## Cheat sheet

| Goal | Move |
|---|---|
| Accurate count | `count_tokens`, same model ID (never `tiktoken`) |
| Reuse a large stable prefix | Prompt cache it; stable content first |
| Confirm caching works | Check `usage.cache_read_input_tokens` > 0 |
| Long conversation growing | **Compact** (summarize) old turns |
| Agent run full of stale tool output | **Context-edit** (prune) it |
| Simple/high-volume task | Route to **Haiku**; lower **effort** |
| Offline bulk job | **Batch API** (~50% off, separate limits) |
| Huge codebase | **Retrieve** relevant files; don't dump the repo |
| Prove a change is worth it | Cost model + ROI + **eval** on quality |

## Quiz (answers below)
1. Why must you never estimate Claude tokens with `tiktoken`? What do you use instead?
2. State the prefix-match rule in one sentence.
3. Name three silent cache invalidators and where each should go instead.
4. Cache writes cost ~1.25–2× and reads ~0.1×. After how many requests does 5-min caching
   break even?
5. Compaction vs context editing — which summarizes, which prunes, and when do you pick each?
6. A workload is offline and bulk. What's the single biggest lever and roughly what does it save?

## Interview questions (what a strong answer covers)
1. **"Walk me through prompt caching."** — Exact-prefix match to a breakpoint; one byte
   invalidates the rest; tools→system→messages order; write ~1.25–2× / read ~0.1×;
   break-even ~2–3; silent invalidators; verify via `cache_read_input_tokens`.
2. **"Our Claude bill tripled — how do you cut it without hurting quality?"** — Count/log
   tokens; cache stable prefixes; route cheaper per task; dial effort down where safe;
   Batch offline work; compact/prune context; gate everything on an eval.
3. **"Compaction vs context editing?"** — Summarize (keep gist) vs prune (remove noise);
   long conversation vs stale agent tool output; risks of each.
4. **"How do you count tokens and budget a request?"** — `count_tokens` with the exact
   model before calling; read `usage` after; never a words×1.3 or `tiktoken` guess.
5. **"Justify an optimization to a skeptical PM."** — Cost model, ROI/break-even, and an
   eval showing quality held — money saved with worse answers is a hidden loss.

## Practice exercises
1. **(Recall)** List the four core cost moves (fewer in / fewer out / cache reuse /
   cheaper model) and one technique for each.
2. **(Debugging)** `cache_read_input_tokens` is always 0 despite a big cached system
   prompt. Give three prefix contents that could be the culprit and the fix for each.
3. **(Design)** A chat product's conversations reach 300 turns. Design the token strategy
   (caching + compaction) and say what you'd cache vs summarize.
4. **(Estimation)** 500k requests/day, 6k input + 800 output tokens on Opus. Compute the
   daily cost, then estimate the saving from moving 70% to Sonnet.
5. **(Trade-off)** Batching halves cost but adds up to 24h latency. Which of your routes
   can move to Batch and which can't, and why?
6. **(Judgment)** A teammate lowered effort everywhere to cut cost and answer quality
   dropped on hard queries. What was the mistake and how do you fix it *and* keep savings?

## Mini-project — "Cut this bill in half"
Take a real (or realistic) workload and:
1. Build the **baseline cost model** from logged `usage` (input/output/cache tokens ×
   price).
2. Apply the §22.9 decision flow: add caching (verify `cache_read`), route the simple
   slice to Haiku, dial effort per route, move any offline part to Batch.
3. Produce a **before/after cost model**, an **ROI/break-even**, and an **eval table**
   (cost, latency, quality) proving quality held.
Target ≥50% cost reduction with no measurable quality loss. This is the exact exercise
you'll run on the production systems from Part XII.

---

### Quiz answers
1. It's a different tokenizer and undercounts (Claude prose ~15–20%, code far more), so
   budgets overrun. Use `POST /v1/messages/count_tokens` with the same model ID.
2. The cache matches an **exact byte prefix** up to a breakpoint; **one changed byte
   invalidates everything after it**.
3. E.g. `datetime.now()`/timestamps, UUIDs/request IDs, per-user IDs, unsorted JSON keys,
   trailing whitespace — each belongs **after** the breakpoint (or removed / sorted), not
   in the cached prefix.
4. Roughly **2 requests** for the 5-minute TTL (~3 for the 1-hour TTL).
5. **Compaction summarizes** (keeps the gist — long conversations); **context editing
   prunes** (removes noise — stale tool results/thinking in long agent runs).
6. The **Batch API** — ~**50% cheaper** and on separate, higher rate limits (~24h latency).

---

**Next:** Chapter 23 — *Evaluation, Testing & Benchmarking Claude Systems*, where the
"gate every change behind an eval" refrain of this chapter becomes a rigorous practice:
building eval sets, LLM-as-judge, regression testing prompts, and measuring quality so
your cost and reliability decisions rest on evidence, not vibes.
