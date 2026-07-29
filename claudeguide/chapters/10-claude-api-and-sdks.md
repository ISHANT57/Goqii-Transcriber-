# Chapter 10 — The Claude API & SDKs

> **Part III — Building on Claude · Chapter 10 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Describe the **Messages API** in depth — the single endpoint, its request and
   response anatomy, and the `tools → system → messages` ordering.
2. Choose and initialize the correct **official SDK** for your language, and
   authenticate correctly (including when `ANTHROPIC_API_KEY` is unset).
3. Build multi-turn conversations, set `max_tokens` sensibly, and know **when
   streaming is required rather than optional**.
4. Count tokens accurately with the model's own counter, and handle errors with
   **typed exception classes** and sane retries.
5. Query the **Models API** for live capabilities, and write a first end-to-end
   request in both **Python and TypeScript**.

## Prerequisites
- Chapters 1–2 (model family; adaptive thinking + `effort`).
- Chapter 9 (Claude Code) — this chapter is the layer *below* that harness.
- You can run Python or Node and set an environment variable.

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P10.1** — Write and run a first request in Python *and* TypeScript; print the
  text and the `usage` block.
- **P10.2** — Add a multi-turn loop, streaming, `count_tokens` pre-flight, and a typed
  error-handling chain.

## Exercises
Six, from recall to an error-handling design decision.

## Common mistakes this chapter inoculates against
- Reaching for `requests`/`fetch` when an official SDK exists for your language.
- Asking the user for an API key when a login profile is already configured.
- A single broad `except`/`catch` that erases the retryable/non-retryable distinction.
- Setting large `max_tokens` on a **non-streaming** request and hitting an HTTP timeout.
- Estimating Claude tokens with `tiktoken` (wrong tokenizer) instead of `count_tokens`.

---

## 10.1 One endpoint to rule them all

Everything Claude does through the developer platform goes through a **single
endpoint**: `POST /v1/messages`. Tool use, vision, structured outputs, thinking,
caching — these are all *features of this one endpoint*, configured by parameters, not
separate APIs. Internalizing that keeps the whole platform small in your head.

Recall from Chapter 1 the order in which the model sees your inputs:

```mermaid
flowchart LR
    A[tools<br/>function definitions] --> B[system<br/>durable instructions]
    B --> C[messages<br/>user/assistant history]
    C --> D[Model generates]
    D --> E[Response:<br/>content + stop_reason + usage]
```

That ordering — **`tools → system → messages`** — is load-bearing. Stable content
first (tools, system) so it can be cached; volatile content last (the newest user
turn). It's the foundation of prompt caching (Chapter 22).

### Request anatomy

A minimal request needs `model`, `max_tokens`, and `messages`. The common optional
fields:

| Field | Purpose |
|---|---|
| `model` | Which model (e.g. `claude-opus-4-8`) — **required** |
| `max_tokens` | Hard cap on output tokens — **required** |
| `messages` | Alternating `user`/`assistant` turns, ending on the newest user turn |
| `system` | Durable instructions / role / constraints |
| `tools` | Function definitions the model may request |
| `thinking` | `{type: "adaptive"}` for internal reasoning (Chapter 2) |
| `output_config` | `{effort: "..."}` and/or `{format: {...}}` for structured output |
| `stream` | `true` to stream tokens as they generate |

### Response anatomy

The response is not a bare string. Key fields:

- **`content`** — a *list of typed blocks*, not one string. You may get `text` blocks,
  `thinking` blocks, `tool_use` blocks. Always iterate and check `block.type`.
- **`stop_reason`** — *why* it stopped: `end_turn`, `max_tokens`, `tool_use`,
  `stop_sequence`, `pause_turn`, or `refusal`. Branch on it before trusting `content`.
- **`usage`** — token accounting: `input_tokens`, `output_tokens`, and cache fields
  (`cache_read_input_tokens`, `cache_creation_input_tokens`).

> **Guard `stop_reason` first.** Code that reads `content[0].text` unconditionally
> breaks on a `refusal` (empty or partial content) or a pure `tool_use` turn. Check
> `stop_reason`, *then* read content.

---

## 10.2 The official SDKs and language detection

Anthropic ships official SDKs for **Python (`anthropic`), TypeScript
(`@anthropic-ai/sdk`), Java, Go, Ruby, C#, and PHP**. Use the SDK for your project's
language — don't hand-roll HTTP when an SDK exists, and never reach for an OpenAI-
compatible shim.

**How to pick:** infer from the project. `.py`/`pyproject.toml` → Python;
`.ts`/`package.json` → TypeScript (JavaScript uses the same SDK); `pom.xml`/`.java` →
Java; `go.mod` → Go; and so on. Only drop to raw HTTP (`curl`, `httpx`, `fetch`) when
the language has no official SDK or you explicitly need REST.

**WHY use the SDK:** it handles auth resolution, retries with backoff, streaming
helpers, typed errors, typed request/response objects, and pagination — all the
plumbing you'd otherwise reimplement and get subtly wrong.

---

## 10.3 Authentication (and the trap)

The SDKs and the `ant` CLI resolve credentials in a fixed order (first match wins):

1. `ANTHROPIC_API_KEY`
2. `ANTHROPIC_AUTH_TOKEN`
3. The active OAuth profile from `ant auth login`
4. Workload Identity Federation env vars
5. The default profile on disk

The crucial consequence:

> **An unset `ANTHROPIC_API_KEY` does *not* mean there are no credentials.** A bare
> `Anthropic()` / `new Anthropic()` works after `ant auth login` with no env var set.
> Don't prompt the user for a key — check `ant auth status` first.

The mirror-image trap: a **stale exported `ANTHROPIC_API_KEY` silently overrides every
profile**, so requests hit whatever org that key belongs to. Even an empty
`ANTHROPIC_API_KEY=""` wins its precedence slot. If a login profile "isn't working,"
suspect a leftover env var first.

For local development, prefer the zero-argument constructor plus a login profile or an
exported key. Hardcoding a key in source is the one thing never to do.

---

## 10.4 System prompts, multi-turn, and roles

The API is **stateless** — it remembers nothing between calls. You send the *entire*
conversation history on every request, and the model replies to the whole thing.

```python
messages = [
    {"role": "user", "content": "My name is Alice."},
    {"role": "assistant", "content": "Hello Alice!"},
    {"role": "user", "content": "What's my name?"},
]
```

Rules worth committing to memory:

- The **first message must be `user`**.
- Turns generally alternate `user` / `assistant` (consecutive same-role messages are
  merged into one turn).
- The **`system` prompt is a separate top-level field**, not a message — durable role
  and constraints go there.
- To grow a conversation, **append the assistant's `response.content` back** to
  `messages` (the whole content, not just extracted text — critical when tool_use or
  thinking blocks are present) and add the next user turn.

Because you resend history each turn, long conversations cost more per turn — which is
exactly why prompt caching (Chapter 22) and, for very long runs, compaction exist.

---

## 10.5 `max_tokens`, streaming, and when it's mandatory

`max_tokens` is a **hard ceiling on output tokens**. Set it too low and output
truncates mid-thought with `stop_reason: "max_tokens"`; you then retry with a higher
cap — pure waste. Set it sensibly:

| Situation | Sensible `max_tokens` |
|---|---|
| Classification / short label | ~256 |
| Normal non-streaming request | ~16000 (stays under SDK HTTP timeouts) |
| Streaming request | ~64000 (timeouts aren't a concern; give room) |
| Large generation on current models | up to 128K (Haiku 4.5 caps at 64K) — **must stream** |

The hard rule:

> **Large outputs require streaming.** Non-streaming requests hit HTTP timeouts at
> high `max_tokens`. For anything large, use the SDK's streaming helper and collect the
> result with `get_final_message()` / `finalMessage()`.

Streaming also gives you token-by-token output for responsive UIs. Even when you don't
render deltas, `.stream(...)` + `get_final_message()` is the safe pattern for big
`max_tokens`.

---

## 10.6 Token counting — never guess

To budget context or estimate cost, count with the model's own counter:
`client.messages.count_tokens(model=..., messages=...)`. Token counts are
**model-specific** — pass the same model ID you'll run inference on.

> **Do not use `tiktoken`.** It's OpenAI's tokenizer; it undercounts Claude tokens by
> ~15–20% on prose and far more on code. The endpoint is stateless and cheap — count
> each version separately and subtract for diffs.

---

## 10.7 Error handling with typed exceptions

Every SDK maps HTTP status codes to **typed exception classes**. Use them — never
string-match error messages.

| HTTP | Meaning | Retryable? | Python / TS class |
|---|---|---|---|
| 400 | Bad request | No | `BadRequestError` |
| 401 | Auth failure | No | `AuthenticationError` |
| 403 | No permission | No | `PermissionDeniedError` |
| 404 | Bad model ID / endpoint | No | `NotFoundError` |
| 429 | Rate limited | **Yes** | `RateLimitError` |
| ≥500 | Server error | **Yes** | `InternalServerError` |
| — | Network failure | **Yes** | `APIConnectionError` |

**Catch a chain, most-specific first** — a single broad catch erases the retryable vs.
non-retryable distinction the class hierarchy exists to preserve. The SDKs already
retry 429/5xx/network errors with exponential backoff (default `max_retries=2`); your
chain is for cases you handle *differently* (e.g. a 404 from a typo'd model ID).

```python
import anthropic
try:
    msg = client.messages.create(...)
except anthropic.NotFoundError:        # 404 — bad model id
    ...
except anthropic.RateLimitError:       # 429 — back off / retry
    ...
except anthropic.APIStatusError as e:  # any other non-2xx
    print(e.status_code, e.message)
except anthropic.APIConnectionError:   # network, before a response
    ...
```

---

## 10.8 The Models API — capabilities at runtime

Don't hard-code "Opus has a 1M window." Query it:

- `client.models.list()` — enumerate models (auto-paginates).
- `client.models.retrieve("claude-opus-4-8")` — one model's `max_input_tokens` (the
  context window), `max_tokens` (output cap), and a `capabilities` tree (vision,
  thinking, effort, structured outputs).

This is the habit from Chapter 1 made concrete: verify current capability, don't
assume — specs change as models ship.

---

## 10.9 Worked example: first request, two languages

Same request, both official SDKs. Note the shared shape: zero-arg client, `model` +
`max_tokens` + `messages`, iterate typed content blocks.

**Python:**

```python
import anthropic

client = anthropic.Anthropic()  # resolves key or login profile from environment

resp = client.messages.create(
    model="claude-opus-4-8",
    max_tokens=1024,
    system="You are a concise assistant.",
    messages=[{"role": "user", "content": "Name three uses for the Messages API."}],
)

if resp.stop_reason == "refusal":
    print("Refused:", resp.stop_details)
else:
    for block in resp.content:
        if block.type == "text":
            print(block.text)

print("tokens:", resp.usage.input_tokens, "in /", resp.usage.output_tokens, "out")
```

**TypeScript:**

```typescript
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // resolves key or login profile from environment

const resp = await client.messages.create({
  model: "claude-opus-4-8",
  max_tokens: 1024,
  system: "You are a concise assistant.",
  messages: [{ role: "user", content: "Name three uses for the Messages API." }],
});

if (resp.stop_reason === "refusal") {
  console.log("Refused:", resp.stop_details);
} else {
  for (const block of resp.content) {
    if (block.type === "text") console.log(block.text);
  }
}

console.log("tokens:", resp.usage.input_tokens, "in /", resp.usage.output_tokens, "out");
```

**Streaming variant (required for big outputs):**

```python
with client.messages.stream(
    model="claude-opus-4-8", max_tokens=64000,
    messages=[{"role": "user", "content": "Write a long design doc..."}],
) as stream:
    for text in stream.text_stream:
        print(text, end="", flush=True)
    final = stream.get_final_message()   # complete Message, with usage
```

Both examples use adaptive thinking implicitly-off on Opus 4.8 (omitting `thinking`
runs without it — set `thinking={"type": "adaptive"}` explicitly to enable, per
Chapter 2). Everything else you'll layer on — tools (Chapter 11), caching (Chapter 22),
structured outputs — hangs off this same call.

---

## Summary

- **One endpoint, `POST /v1/messages`**, in the order `tools → system → messages`.
  Tool use, vision, thinking, structured outputs are all *parameters of it*.
- The **response is typed blocks + `stop_reason` + `usage`**, not a string. Guard
  `stop_reason` before reading `content`.
- Use the **official SDK** for your language (Python/TS/Java/Go/Ruby/C#/PHP); drop to
  raw HTTP only when there's no SDK. Never mix the two, never use an OpenAI shim.
- **Auth resolves through a chain** — an unset `ANTHROPIC_API_KEY` may still have a
  login profile; a stale one silently overrides profiles. Check `ant auth status`.
- The API is **stateless** — resend full history each turn, appending the assistant's
  whole `content` back.
- **Large `max_tokens` requires streaming**; count tokens with `count_tokens` (never
  `tiktoken`); handle errors with a **typed, most-specific-first** chain.
- Query the **Models API** for live capabilities instead of hard-coding them.

## Key takeaways
1. It's one endpoint and a stateless call — the whole platform is smaller than it looks.
2. Read `stop_reason` before `content`, always.
3. Typed exceptions preserve the retryable/non-retryable split; one broad catch throws
   it away.
4. Streaming isn't a nicety for big outputs — it's mandatory to avoid timeouts.

## Cheat sheet

| You want… | Do… |
|---|---|
| A basic call | `messages.create(model, max_tokens, messages)` |
| Durable role/constraints | Top-level `system` field |
| Internal reasoning | `thinking={"type": "adaptive"}` (Chapter 2) |
| Big output without timeouts | `.stream(...)` + `get_final_message()`/`finalMessage()` |
| An accurate token count | `messages.count_tokens(model=..., ...)` |
| A model's real limits/capabilities | `models.retrieve(id)` |
| Robust error handling | Typed chain: `NotFound`→`RateLimit`→`APIStatusError`→`APIConnection` |
| Multi-turn | Append full `response.content` + new user turn; resend all |

## Quiz (answers below)
1. What single endpoint underlies every Messages API feature, and in what input order?
2. Why must you check `stop_reason` before reading `response.content[0]`?
3. `ANTHROPIC_API_KEY` is unset. Should you ask the user for a key? What do you check?
4. When is streaming *required* rather than optional?
5. Why is one broad `except APIError` worse than a most-specific-first chain?
6. Why must `count_tokens` use the same model ID you'll run inference on?

## Interview questions (what a strong answer covers)
1. **"Walk me through a Messages API request/response."** — Single endpoint; `tools →
   system → messages`; typed content blocks; `stop_reason`; `usage`.
2. **"How does authentication resolve in the SDKs?"** — Ordered chain (env key → auth
   token → login profile → WIF → disk profile); unset key ≠ no creds; stale key
   shadows profiles.
3. **"How do you handle errors robustly?"** — Typed classes, most-specific-first,
   separate retryable (429/5xx/network) from non-retryable (4xx); SDK auto-retries.
4. **"When and why do you stream?"** — Large `max_tokens` risks HTTP timeouts; stream +
   `get_final_message`; also for responsive UIs.
5. **"How do you get a model's real context window in code?"** — Models API
   (`retrieve`/`list`), read `max_input_tokens`/`max_tokens`/`capabilities`; never
   hard-code.

## Practice exercises
1. **(Recall)** Name the three required fields on a Messages request.
2. **(Reasoning)** Explain why appending only the extracted text (not full `content`)
   back into history breaks tool-use and thinking flows.
3. **(Code)** Write a Python multi-turn loop that resends history and prints token
   usage each turn.
4. **(Design)** Write a typed error-handling chain that retries 429/5xx/network up to 3
   times and surfaces 400/404 to the caller immediately.
5. **(Estimation)** You must fit a 300-page PDF plus instructions in context. Outline
   how you'd verify it fits without guessing.
6. **(Judgment)** A teammate sets `max_tokens=120000` on a non-streaming call and it
   times out. Diagnose and fix.

## Mini-project — "Resilient chat client"
Build a small CLI chat client that: (1) uses the official SDK with the zero-arg client;
(2) maintains multi-turn history correctly (append full `content`); (3) streams
responses and collects the final message; (4) runs a `count_tokens` pre-flight and
prints the estimate; (5) wraps calls in a typed, most-specific-first error chain with
bounded retries on 429/5xx. Then, as a stretch, add a `models.retrieve` check at
startup that prints the model's context window and refuses to run if the model ID is
invalid. (This becomes the reliable API layer under the agents you'll build in Part IV.)

---

### Quiz answers
1. `POST /v1/messages`; the model sees inputs in the order **`tools → system →
   messages`**.
2. A `refusal` returns empty or partial content, and a `tool_use` turn may carry no
   text block — reading `content[0].text` blindly then throws or returns garbage.
3. **No** — check `ant auth status` first; a login profile (or auth token) may already
   be active. Only prompt for a key if no credential source is configured.
4. When `max_tokens` is large (well above ~16K) — non-streaming requests hit HTTP
   timeouts, so you must stream and use `get_final_message()`/`finalMessage()`.
5. A single broad catch collapses retryable (429/5xx/network) and non-retryable (4xx)
   into one path, so you can't back-off-and-retry the transient ones or fail fast on the
   permanent ones.
6. Tokenization is model-specific — different model generations use different
   tokenizers, so a count from the wrong model ID is inaccurate for budgeting or cost.

---

**Next:** Chapter 11 — *Tool Use & Function Calling*, where the single `/v1/messages`
call becomes a loop: how tools are defined, how `stop_reason: "tool_use"` drives the
agentic cycle, the SDK Tool Runner vs. the manual loop, and how server-side tools like
web search and code execution differ from the tools you implement yourself.
