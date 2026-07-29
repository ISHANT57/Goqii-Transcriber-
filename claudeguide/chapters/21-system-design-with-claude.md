# Chapter 21 — System Design with Claude

> **Part VIII — Production Systems · Chapter 21 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Design a **production Claude service** end-to-end — from the edge request to the
   model call to persistence — and reason about where latency, cost, and failure
   actually come from.
2. Distinguish the three capacity limits that govern every deployment — **latency
   (TTFT, streaming), throughput, and rate limits (ITPM/OTPM/RPM)** — and design so
   none of them silently caps you.
3. Apply the durability toolkit — **queues, batching, retries with backoff,
   idempotency, timeouts, fallbacks, and graceful degradation** — correctly, knowing
   *why* each exists and what it costs.
4. Instrument a Claude system for **observability**: log prompts, token usage,
   latency, and cost per request; trace multi-step agent runs.
5. Choose between **synchronous, queued, and event-driven** architectures for a given
   workload, and defend the choice.

## Prerequisites
- Chapters 1–2 (model family, the three levers, effort) and ideally Chapter 11–12
  (tool use and agents).
- Basic distributed-systems literacy: queues, retries, HTTP status codes.

## Estimated study time
- **Reading:** 65–80 minutes. **With the project and exercises:** ~3–3.5 hours.

## Practical projects
- **P21.1** — Build a resilient Claude client wrapper with timeout, exponential
  backoff + jitter on 429/529, an idempotency key, and structured usage logging.
- **P21.2** — Add a Haiku→Sonnet fallback path and a degradation mode that serves a
  cached/canned answer when the model is unavailable; load-test it.

## Exercises
Six, from recall to an architecture-defense decision.

## Common mistakes this chapter inoculates against
- Treating the Claude API like a fast, always-up local function call.
- Retrying on errors you must **not** retry (a 400, or a non-idempotent write).
- Hitting a **token-per-minute** ceiling and blaming "the model is slow."
- Building a synchronous request path for a job that takes 90 seconds.
- Shipping with no per-request record of tokens, cost, latency, or which model ran —
  then being unable to explain the bill or debug a regression.

---

## 21.1 Why a Claude service is not a normal microservice

A call to Claude violates almost every assumption you hold about an internal RPC.
A normal microservice call returns in single-digit milliseconds, is cheap, is
roughly deterministic, and either succeeds or fails cleanly. A Claude call is:

- **Slow and variable.** A large generation can take *tens of seconds*. Latency
  depends on output length and effort, not just load.
- **Expensive and metered.** Every call costs real money proportional to tokens, and
  you are rate-limited on **tokens per minute**, not just requests per second.
- **Non-deterministic.** The same input can yield different output; failures include
  *semantic* ones (a wrong answer) that no HTTP status will flag.
- **Capacity-shared.** You compete for tokens against your own other routes.

Every design decision in this chapter follows from those four properties. The core
discipline is: **treat the model call as a slow, costly, rate-limited, fallible
remote dependency — and wrap it accordingly.**

---

## 21.2 The three capacity limits you design against

### Latency: TTFT and streaming

Two latency numbers matter, and conflating them is a classic error.

- **TTFT (time to first token)** — how long until the model emits its *first* output
  token. This is dominated by input size (the model must read your whole prompt) and
  by thinking/effort (the model may think before emitting). It's what a user
  perceives as "responsiveness."
- **Total generation time** — TTFT plus the time to stream all output tokens, which
  scales roughly linearly with output length.

**Streaming** (`stream: true`, Server-Sent Events) is the single most important
latency tool. It does *not* make total generation faster, but it collapses
*perceived* latency: the user sees text appearing at TTFT instead of staring at a
spinner for 30 seconds. It also **prevents HTTP timeouts** on large outputs — a
non-streamed 90-second generation will trip proxy/load-balancer idle timeouts and
fail. **Rule: any output that can exceed a few thousand tokens must stream.**

| Lever | Effect on TTFT | Effect on total time |
|---|---|---|
| Smaller prompt (less input) | Lower | Lower |
| Prompt caching (cached prefix) | **Much lower** | Lower |
| Lower effort / thinking off | Lower | Lower |
| Shorter `max_tokens` | No change | Lower |
| Cheaper/faster model (Haiku) | Lower | Lower |
| Streaming | No change (same first token) | No change — but *perceived* latency collapses |

### Throughput

Throughput is requests (or tokens) completed per unit time across your fleet. Because
each call is slow, throughput is governed by **concurrency** — how many in-flight
calls you can sustain — which in turn is bounded by your rate limits and your worker
pool. You scale throughput horizontally (more workers/consumers) up to the rate-limit
ceiling, then you must raise the ceiling or shed/queue load.

### Rate limits: RPM, ITPM, OTPM

Anthropic enforces per-model, per-org limits on three axes:

- **RPM** — requests per minute.
- **ITPM** — **input** tokens per minute.
- **OTPM** — **output** tokens per minute.

The trap: teams monitor RPM and are blindsided when they hit **ITPM** first because
their prompts are huge (long context, big documents), or **OTPM** because they
generate long outputs. A 429 with `retry-after` is the signal. **Design implication:**
shrinking prompts (caching, retrieval instead of dumping whole docs) doesn't just cut
cost — it raises your effective throughput under ITPM. Track headroom on *all three*
axes, not just RPM.

> **The Batch API bypasses this pressure for async work:** submit a batch, results
> return within ~24h, at roughly **50% cost** and under separate, far higher limits.
> If a workload doesn't need an immediate answer, batching is often both cheaper and
> higher-throughput than real-time calls. (More in Chapter 22.)

---

## 21.3 The durability toolkit

### Timeouts

Always set an explicit client timeout, and set it **generously** for streaming calls
(a long generation is legitimately long). Never rely on the default socket timeout —
it's usually too short for large generations and too long for a hung connection. Pair
a total timeout with streaming so a healthy-but-slow call isn't killed while a truly
hung one still dies.

### Retries with exponential backoff and jitter

Some failures are transient and *should* be retried; others must never be. Get this
table wrong and you either drop recoverable work or hammer a struggling API.

| Status | Meaning | Retry? |
|---|---|---|
| `429` | Rate limited (RPM/ITPM/OTPM) | **Yes**, honor `retry-after`, backoff |
| `529` | API overloaded | **Yes**, backoff + jitter |
| `500/503` | Transient server error | **Yes**, a few times |
| `400` | Bad request (malformed, too many tokens) | **No** — it will fail identically |
| `401/403` | Auth/permission | **No** — fix credentials |
| `413` / context overflow | Prompt too large | **No** — shrink the prompt first |

Use **exponential backoff with jitter** (e.g. `base * 2^attempt` plus a random spread)
so a fleet of retrying workers doesn't synchronize into a thundering herd. The
official SDKs implement sane retry defaults — prefer configuring those over hand-rolling,
but understand the policy you're configuring.

### Idempotency

Retries and queues both create the risk of **running the same expensive call twice**.
Two protections:

1. **Idempotency keys** on the request, so a retried create is de-duplicated by the
   API rather than billed and executed twice.
2. **Idempotent *effects*.** If the model call triggers a side effect (charge a card,
   send an email, write a row), guard that effect with your own dedupe key. The model
   call being retried must not send two emails.

> **Non-idempotent tool calls are the sharp edge of agents.** When an agent retries a
> step that calls `POST /refund`, idempotency is the only thing between you and a
> double refund. Design tools to be idempotent or to no-op on a repeated key.

### Fallbacks and graceful degradation

When the primary path fails or is too slow, degrade in a defined order rather than
returning an error:

- **Model fallback:** primary model overloaded (529) → retry briefly → fall back to a
  different tier or region. (Note the quality/cost change and log it.)
- **Effort fallback:** under load, drop `high`→`medium` to cut latency and token
  pressure.
- **Cached/canned answer:** if the model is entirely unavailable, serve a cached prior
  answer, a retrieval-only answer, or an honest "we can't answer right now" — never a
  hung request.

**Graceful degradation is a product decision, not just an ops one:** decide in advance
what a "good enough when degraded" response looks like for each route.

---

## 21.4 Synchronous, queued, or event-driven?

The biggest architectural fork is **how the work is dispatched**.

| Pattern | When | Trade-offs |
|---|---|---|
| **Synchronous** (request → model → response, streamed) | Interactive, sub-~30s, one call | Simplest; but ties up a connection; bad for long/multi-step jobs |
| **Queued / async worker** | Job > 30s, multi-step agent, spiky load | Decouples client from work; needs a job store + polling/webhook; must handle idempotency |
| **Event-driven** | Pipelines, fan-out, "when X happens, summarize it" | Scales & isolates; harder to trace; eventual consistency |
| **Batch API** | Large offline jobs, no latency need | ~50% cheaper, higher limits, ~24h latency |

The decisive question is **duration and interactivity**. A chat reply streams
synchronously. An "analyze this 200-page contract and produce a report" job belongs on
a queue: accept the request, return a `job_id` immediately, do the work in a worker,
and deliver via polling or webhook. Forcing that onto a synchronous path guarantees
timeouts and terrible resource utilization.

**Queues also give you back-pressure.** When traffic spikes past your ITPM ceiling, a
queue absorbs the surge and your workers drain it at a sustainable rate, instead of a
wall of 429s. A queue's depth is also your best early-warning metric that you're
under-provisioned.

---

## 21.5 Caching layers

A production Claude system has (at least) two distinct caches; don't confuse them.

1. **Prompt caching (server-side, provider).** Caches a *prefix* of your prompt (tools
   + system + stable context) inside Anthropic's infrastructure so repeated requests
   skip re-processing it. Cache **reads cost ~0.1×** input; it slashes both **TTFT and
   cost** on repeated large prefixes. Covered in depth in Chapter 22 — the key design
   rule is *stable content first, volatile content last*.
2. **Response caching (your side).** If identical inputs recur (same FAQ question, same
   document summarized twice), cache the *final answer* in your own store (Redis, etc.)
   keyed by a hash of the normalized input. A cache hit is a call you never make —
   infinitely cheaper and faster than any model optimization.

A **semantic cache** (embed the query, return a prior answer if a near-duplicate
exists) sits between the two: powerful for high-volume FAQ-like traffic, but risky if
"near-duplicate" queries actually need different answers. Use it where recall of a
slightly-stale answer is acceptable, and always with a similarity threshold you've
tuned against real traffic.

---

## 21.6 Databases and state

Claude is stateless per call — *you* own all state. Typical stores:

- **Conversation/session store** (Postgres, or a document store) — message history,
  thinking blocks (pass back unchanged on the same model), and summaries after
  compaction.
- **Job store** — for async work: `job_id`, status, input, result, retry count,
  idempotency key.
- **Vector store** — embeddings for RAG (Chapter 20).
- **Usage/audit log** — the observability backbone (next section).

A practical warning: conversation histories grow without bound and will eventually
blow the context window and your bill. Design a **compaction/summarization strategy**
(Chapter 22) into the session store from day one — summarize or prune old turns rather
than replaying the full transcript every request.

---

## 21.7 Observability: you cannot operate what you cannot see

This is the section teams skip and regret. **Every Claude call must emit a structured
record.** At minimum, per request log:

- `request_id`, `route`, `model`, `effort`
- `input_tokens`, `output_tokens`, **`cache_read_input_tokens`**, `cache_creation_input_tokens`
- `latency_ttft_ms`, `latency_total_ms`
- `stop_reason`, retry count, and whether a fallback fired
- **computed cost** (from tokens × the model's price)
- a hash or reference to the prompt (log full prompts only where privacy allows)

From that one record you can answer every operational question: *Why did the bill
jump? Which route is slow? Is caching working (are `cache_read` tokens non-zero)? Which
model actually ran?* The single most useful derived metric is **cost per successful
outcome** (per resolved ticket, per generated report), not cost per token.

**Tracing agent runs.** A single agent turn can spawn many model calls and tool calls.
Give each run a **trace ID** and each step a **span**, so you can reconstruct the whole
tree: which tools were called, what they returned, how many tokens each step burned,
where it looped. Without tracing, a misbehaving agent is an opaque, expensive black
box. Alert on **runaway loops** (step count or token spend per run exceeding a
threshold) — an agent stuck in a retry loop can burn a fortune in minutes.

---

## 21.8 A reference architecture

Putting it together — a production Claude service handling both interactive and
long-running work:

```mermaid
flowchart TD
    U[Client] --> GW[API Gateway<br/>auth · rate-limit · idempotency key]
    GW --> R{Interactive<br/>or long job?}
    R -- interactive --> SC[Sync handler]
    R -- long job --> Q[(Job Queue)]
    Q --> W[Worker pool]
    SC --> RC{Response<br/>cache hit?}
    W --> RC
    RC -- hit --> RESP[Return cached answer]
    RC -- miss --> CL[Claude client wrapper<br/>timeout · retry+backoff · fallback]
    CL --> API[[Claude API<br/>prompt cache · streaming]]
    API -. 429/529 .-> CL
    CL --> FB{Success?}
    FB -- no --> DEG[Degrade:<br/>fallback model / canned answer]
    FB -- yes --> RESP
    CL --> OBS[(Observability:<br/>tokens · cost · latency · traces)]
    W --> DB[(State: sessions · jobs · vectors)]
    RESP --> U
    DEG --> U
```

Every arrow into the Claude API passes through the **client wrapper** — the one place
timeouts, retries, fallbacks, and logging live. Centralizing that is the difference
between a system you can operate and a scattering of raw SDK calls you can't.

---

## 21.9 Worked example: a resilient client wrapper

Here is the heart of P21.1 — a wrapper that most of this chapter's ideas collapse into.
The point is the *structure*, not any single line.

```python
import time, random, hashlib, logging
from anthropic import Anthropic, APIStatusError

client = Anthropic()  # reads ANTHROPIC_API_KEY
log = logging.getLogger("claude")

PRICES = {  # $ per 1M tokens (early-2026 snapshot — verify!)
    "claude-haiku-4-5":  {"in": 1,  "out": 5},
    "claude-sonnet-5":   {"in": 3,  "out": 15},
    "claude-opus-4-8":   {"in": 5,  "out": 25},
}
RETRYABLE = {429, 500, 503, 529}

def cost(model, usage):
    p = PRICES[model]
    return (usage.input_tokens * p["in"] + usage.output_tokens * p["out"]) / 1_000_000

def call_claude(model, system, messages, *, effort="medium",
                max_tokens=1024, idem_key=None, max_retries=4,
                fallback_model=None):
    idem_key = idem_key or hashlib.sha256(
        repr((model, system, messages)).encode()).hexdigest()
    attempt = 0
    while True:
        t0 = time.time()
        try:
            # stream so large outputs never hit an idle timeout
            with client.messages.stream(
                model=model, system=system, messages=messages,
                max_tokens=max_tokens,
                extra_headers={"Idempotency-Key": idem_key},
                # effort / thinking config per Chapter 11
            ) as stream:
                text = "".join(chunk for chunk in stream.text_stream)
                final = stream.get_final_message()
            log.info("claude_ok", extra={
                "model": model, "route_effort": effort,
                "in_tok": final.usage.input_tokens,
                "out_tok": final.usage.output_tokens,
                "cache_read": getattr(final.usage, "cache_read_input_tokens", 0),
                "ttft_ms": None, "total_ms": int((time.time()-t0)*1000),
                "cost_usd": round(cost(model, final.usage), 6),
                "stop_reason": final.stop_reason, "attempt": attempt})
            return text
        except APIStatusError as e:
            if e.status_code not in RETRYABLE or attempt >= max_retries:
                if fallback_model and e.status_code in {429, 529}:
                    log.warning("falling back", extra={"to": fallback_model})
                    return call_claude(fallback_model, system, messages,
                                       effort=effort, max_tokens=max_tokens,
                                       idem_key=idem_key, max_retries=1)
                raise  # 400/401/etc, or out of retries: do NOT loop
            # exponential backoff + jitter, honor retry-after on 429
            wait = float(e.response.headers.get("retry-after",
                          min(2 ** attempt, 30))) + random.uniform(0, 0.5)
            log.warning("retrying", extra={"status": e.status_code,
                        "attempt": attempt, "wait_s": round(wait, 2)})
            time.sleep(wait)
            attempt += 1
```

What to notice, mapped to the chapter:

- **Streaming** (§21.2) prevents idle timeouts on big outputs.
- **Retryable-only** status handling (§21.3): 400s raise immediately; 429/529 back off.
- **Backoff + jitter** avoids the thundering herd; **`retry-after`** is honored.
- **Idempotency key** (§21.3) makes a retried call safe.
- **Fallback model** (§21.3) degrades instead of failing.
- **Structured usage log** (§21.7) records tokens, cost, latency, stop reason — the
  raw material for every dashboard and every bill investigation.

This wrapper is ~60 lines and eliminates whole categories of production incident. It is
the smallest artifact that separates "we called the API" from "we operate a service."

---

## Summary

- A Claude call is a **slow, costly, rate-limited, fallible remote dependency** — never
  a normal RPC. Every pattern here follows from that.
- Design against **three limits**: latency (TTFT + streaming), throughput (concurrency),
  and rate limits (**RPM/ITPM/OTPM** — watch all three, not just RPM).
- The durability toolkit: **timeouts, retries with backoff+jitter on the right status
  codes only, idempotency, fallbacks, graceful degradation.** Never retry a 400 or a
  non-idempotent effect.
- Dispatch by **duration/interactivity**: sync for chat, **queues** for long/multi-step
  jobs (they also give back-pressure), event-driven for pipelines, **Batch** for cheap
  offline work.
- Two caches: **provider prompt caching** (prefix, ~0.1× reads, cuts TTFT+cost) and
  **your response cache** (a hit is a call you never make).
- **You own all state.** Plan compaction into the session store from day one.
- **Observability is non-optional:** log tokens, cost, latency, model, stop reason per
  call; trace agent runs; alert on runaway loops.

## Key takeaways
1. Wrap every model call in one client that owns timeout, retry, fallback, and logging.
2. ITPM/OTPM cap you before RPM does when prompts or outputs are large.
3. Stream anything that can be long — for perceived latency *and* to dodge timeouts.
4. The most important metric is **cost per successful outcome**, not per token.

## Cheat sheet

| Need | Reach for |
|---|---|
| Large output without timeouts | **Stream** it |
| Repeated large prefix | **Prompt caching** (stable content first) |
| Identical inputs recur | **Response cache** on your side |
| Job > ~30s or multi-step | **Queue + worker**, return `job_id` |
| Cheap, high-volume, no latency need | **Batch API** (~50% off) |
| 429/529 | Retry with **backoff+jitter**, honor `retry-after` |
| 400/401 | **Do not retry** — fix the request/creds |
| Retried write / tool side effect | **Idempotency key** on request *and* effect |
| Primary overloaded | **Fallback** model/effort, else canned answer |
| Operate the system at all | **Per-call usage log** + **agent-run tracing** |

## Quiz (answers below)
1. Name the three rate-limit axes. Which one blindsides teams with large prompts?
2. Does streaming make total generation faster? What does it actually buy you?
3. Which of these do you retry: 429, 400, 529, 401? Why the split?
4. Why is an idempotency key essential once you add retries or queues?
5. A job takes 90 seconds. Why is a synchronous endpoint the wrong home for it?
6. Name three fields every per-call usage log should contain and one question each answers.

## Interview questions (what a strong answer covers)
1. **"Design a production service around Claude."** — Client wrapper (timeout/retry/
   fallback/log); sync vs queue by duration; ITPM/OTPM not just RPM; prompt + response
   caching; observability + tracing; graceful degradation.
2. **"How do you handle rate limits at scale?"** — Backoff+jitter honoring `retry-after`;
   queue for back-pressure; shrink prompts (caching/retrieval) to raise ITPM headroom;
   Batch API for async; monitor all three axes.
3. **"What's the difference between prompt caching and response caching?"** — Provider-
   side prefix cache (~0.1× reads, cuts TTFT+cost) vs your own final-answer cache (a hit
   is zero model calls); semantic cache in between with its recall risk.
4. **"An agent's cost spiked 20× overnight — how do you find out why?"** — Per-call usage
   log + trace IDs/spans; look for runaway loops, effort creep, cache misses
   (`cache_read`=0), a model fallback firing; alert on tokens/steps per run.
5. **"When would you not call the API in real time at all?"** — Batch API for offline
   bulk work (~50% cheaper, higher limits); response cache for recurring inputs.

## Practice exercises
1. **(Recall)** List the durability toolkit (six items) and one failure each prevents.
2. **(Reasoning)** Your RPM usage is at 30% but you're getting 429s. What's likely
   happening and how do you confirm it?
3. **(Design)** Sketch the request flow for "upload a contract, get a risk report,"
   which takes ~2 minutes. Where's the queue, the job store, the delivery mechanism?
4. **(Trade-off)** You add a semantic response cache and support-answer quality drops.
   What went wrong and how do you tune it?
5. **(Debugging)** Given a usage log where `cache_read_input_tokens` is always 0 on a
   route with a huge stable system prompt, what's broken and where do you look?
6. **(Judgment)** A teammate wants to retry *all* failed calls three times. Which
   failures make this dangerous, and what's the correct policy?

## Mini-project — "Resilient Claude Gateway"
Extend the §21.9 wrapper into a small service:
1. An HTTP endpoint that streams interactive answers and a `/jobs` endpoint that queues
   long ones and returns a `job_id` + status polling.
2. Backoff+jitter, idempotency keys, and a Haiku→Sonnet fallback.
3. A `/metrics` view aggregating the usage log: total cost, p50/p95 latency, cache-hit
   rate, and fallback rate per route.
Load-test it past your rate limit and watch the queue absorb the surge and the
degradation path fire. This gateway is the backbone the multi-agent projects in Part XII
plug into.

---

### Quiz answers
1. **RPM, ITPM, OTPM.** **ITPM** (input tokens/min) blindsides teams with large prompts
   long before RPM is reached.
2. **No** — total generation time is the same. It buys **collapsed *perceived* latency**
   (text at TTFT) and avoids **idle HTTP timeouts** on long outputs.
3. Retry **429 and 529** (transient: rate limit / overload) with backoff. **Don't** retry
   **400** (bad request — fails identically) or **401** (auth — fix creds).
4. Retries and queues can execute the *same* expensive call twice; the key de-duplicates
   the request and (with your own guard) the side effect, preventing double charges/emails.
5. It exceeds proxy/LB idle timeouts and pins a connection for 90s; it belongs on a queue
   with a `job_id` and async delivery.
6. E.g. **`model`** (which model ran → explains cost/quality), **`output_tokens`** (drives
   cost & OTPM), **`latency_total_ms`** (which route is slow). Also cost, `cache_read`,
   stop_reason, retry/fallback flags.

---

**Next:** Chapter 22 — *Token Optimization & Cost Engineering*, where we turn the cost
levers introduced here — accurate counting, prompt caching, compaction vs context
editing, cheaper-model routing, the effort dial, and the Batch API — into a rigorous,
measurable cost-reduction practice with a worked ROI model.
