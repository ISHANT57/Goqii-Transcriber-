# Chapter 11 — Tool Use, Function Calling, Streaming & Code Execution

> **Part III — Building with Claude · Chapter 11 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Define tools the way Claude expects them — name, description, JSON-schema
   `input_schema` — and write descriptions that make the model call them at the
   right time.
2. Implement the **tool-use loop** by hand (manual loop) and explain every step,
   then know when to hand that loop to the SDK **Tool Runner** instead.
3. Steer tool behaviour with **`tool_choice`**, exploit **parallel tool use**, and
   handle tool **errors** without silently corrupting the conversation.
4. Guarantee machine-readable output with **strict tool use** and **structured
   outputs**.
5. Use **server-side tools** — web search, web fetch, and code execution — that run
   on Anthropic's infrastructure with no execution loop of your own.
6. Understand **streaming** mechanics (the SSE event sequence) and decide *when*
   streaming is mandatory versus optional.
7. Reason about the **token cost** every tool adds to a request.

## Prerequisites
- Chapters 1–2 (the model family, the three levers, adaptive thinking and `effort`).
- Comfort reading Python and TypeScript.
- A mental model of the single `POST /v1/messages` endpoint from Chapter 1.

## Estimated study time
- **Reading:** 70–85 minutes. **With projects/exercises:** ~3.5 hours.

## Practical projects
- **P11.1** — Build a manual tool-use loop with two tools (`get_weather`,
  `search_db`), and instrument it to print every `stop_reason` and token count.
- **P11.2** — Re-implement P11.1 using the Tool Runner, then add a human-approval
  gate on a destructive tool without leaving the runner.

## Exercises
Six, from recall to a design decision on tool-vs-bash granularity.

## Common mistakes this chapter inoculates against
- Splitting parallel tool results across multiple user messages (silently teaching
  Claude to stop parallelising).
- Dropping a failed tool call instead of returning `is_error: true`.
- Raw-string-matching a tool's serialized JSON input instead of parsing it.
- Declaring a schemaless Anthropic tool (`bash`, `text_editor`) *with* an
  `input_schema`, creating a broken custom tool of the same name.
- Believing you must hand-write the agentic loop to get approval gates or logging.
- Forgetting that every tool definition sits in the prompt on **every** request and
  costs input tokens.

---

## 11.1 What a tool actually is

In Chapter 1 we established that Claude does one thing: predict the next token. A
tool doesn't change that. A **tool** is a *description of a function you are willing
to run*, placed in the prompt so the model can emit — as ordinary tokens — a
structured request to call it. You execute the function. You feed the result back.
The model reads it and continues.

That is the whole idea. "Function calling," "tool use," and "agents" are all built
on this one mechanic. The model never runs your code; it only asks.

A tool definition has exactly three parts:

```json
{
  "name": "get_weather",
  "description": "Get the current weather for a location. Call this whenever the user asks about current conditions, temperature, or forecasts for a place.",
  "input_schema": {
    "type": "object",
    "properties": {
      "location": { "type": "string", "description": "City and state, e.g. 'Austin, TX'" },
      "unit": { "type": "string", "enum": ["celsius", "fahrenheit"] }
    },
    "required": ["location"]
  }
}
```

- **`name`** — a specific verb-noun identifier (`search_database`, not `db`).
- **`description`** — the single most important field. Claude decides *whether* and
  *when* to call the tool almost entirely from this text.
- **`input_schema`** — a JSON Schema for the arguments. `enum` pins fixed choices;
  `required` marks mandatory fields.

> **WHY descriptions dominate.** The model has no access to your source code, your
> comments, or your intentions — only the description string. On recent Opus models,
> which reach for tools more conservatively than earlier ones, a description that
> states the *trigger condition* ("Call this when the user asks about current
> prices or recent events") measurably raises the should-call rate over one that
> only says *what* the tool does. Be prescriptive about **when**, not just **what**.

**Best-practice checklist for definitions**

| Do | Don't |
|---|---|
| Verb-noun names (`send_email`) | Vague names (`email`, `do`) |
| Trigger condition in the description | Description of implementation detail |
| `enum` for fixed value sets | Free-text where a set exists |
| Describe every property | Bare `{"type": "string"}` |
| Keep the tool set focused (~a handful) | Dozens of overlapping tools |

**WHEN NOT to add a tool:** if the task is pure text generation with no external
action or data, tools only add tokens and a chance of mis-firing. A summariser
needs no tools.

---

## 11.2 The manual tool-use loop

Here is the flow that underlies every agent (Chapter 12). Your code and the model
take turns until the model stops asking for tools.

```mermaid
flowchart TD
    A[Build messages + tools] --> B[POST /v1/messages]
    B --> C{stop_reason?}
    C -- end_turn --> Z[Done: read final text]
    C -- tool_use --> D[Append assistant content verbatim]
    D --> E[Execute each tool_use block]
    E --> F[Append ONE user message<br/>with all tool_result blocks]
    F --> B
    C -- pause_turn --> G[Append assistant content, re-send]
    G --> B
```

The rules that keep this loop correct:

1. When `stop_reason == "tool_use"`, append the assistant's **entire** `content`
   (including the `tool_use` blocks) back onto `messages` — unedited.
2. Execute each `tool_use` block. Collect the results.
3. Return **all** results in a **single** `user` message, each as a `tool_result`
   block carrying the matching `tool_use_id`.
4. Loop until `stop_reason == "end_turn"`.

A worked manual loop in Python:

```python
import anthropic, json

client = anthropic.Anthropic()

tools = [{
    "name": "get_weather",
    "description": "Get current weather for a city. Call when the user asks about "
                   "current conditions or temperature.",
    "input_schema": {
        "type": "object",
        "properties": {"location": {"type": "string"}},
        "required": ["location"],
    },
}]

def run_tool(name, tool_input):
    if name == "get_weather":
        return f"18°C and clear in {tool_input['location']}"
    return "unknown tool"

messages = [{"role": "user", "content": "What's the weather in Oslo?"}]

while True:
    resp = client.messages.create(
        model="claude-opus-4-8",
        max_tokens=1024,
        thinking={"type": "adaptive"},
        tools=tools,
        messages=messages,
    )
    if resp.stop_reason != "tool_use":
        break

    messages.append({"role": "assistant", "content": resp.content})  # verbatim

    results = []
    for block in resp.content:
        if block.type == "tool_use":
            out = run_tool(block.name, block.input)   # block.input is already parsed
            results.append({
                "type": "tool_result",
                "tool_use_id": block.id,
                "content": out,
            })
    messages.append({"role": "user", "content": results})  # ALL results, ONE message

print(resp.content[0].text)
```

> **ADVANTAGES of the manual loop:** total control over the transport, the message
> shape, and any bespoke control flow. **DISADVANTAGES:** it's boilerplate you must
> keep correct — verbatim append, matching IDs, single result message — and it's
> easy to get subtly wrong. For most custom-tool agents, prefer the Tool Runner
> (next). **TRADE-OFF:** own the loop only when you genuinely need control the
> runner doesn't expose, or you'd rather not take the beta dependency.

**One gotcha: `pause_turn`.** When you use *server-side* tools (§11.6), the API runs
its own internal sampling loop. If that loop hits its iteration limit, the response
comes back with `stop_reason == "pause_turn"`. To continue, append the assistant
content and re-send the request — do **not** inject an extra "Continue" message; the
trailing `server_tool_use` block tells the server to resume on its own.

---

## 11.3 The Tool Runner: let the SDK drive the loop

The **Tool Runner** (`client.beta.messages.tool_runner`) is a beta SDK helper that
automates exactly the loop above *for the tools you define*. You write the tool
functions; the runner calls the API, detects `tool_use`, runs your functions, feeds
results back, and repeats until the model stops.

Python (`@beta_tool` decorator generates the schema from the type hints):

```python
from anthropic import Anthropic
from anthropic.lib.tools import beta_tool

client = Anthropic()

@beta_tool
def get_weather(location: str) -> str:
    """Get current weather for a city. Call when the user asks about conditions."""
    return f"18°C and clear in {location}"

runner = client.beta.messages.tool_runner(
    model="claude-opus-4-8",
    max_tokens=1024,
    tools=[get_weather],
    messages=[{"role": "user", "content": "Weather in Oslo?"}],
)
final = runner.until_done()
print(final.content[0].text)
```

TypeScript uses `betaZodTool` (Zod schema) or `betaTool` (raw JSON Schema) plus
`client.beta.messages.toolRunner(...)`. Java, Go, Ruby, C#, and PHP all ship the
runner too.

> **"But I need control" is rarely a reason to drop to the manual loop.** The runner
> yields the assistant message *before* your tools execute, so you can intervene:
> approval gates (gate inside the tool function, or override the pending call before
> it runs), error interception, result modification (e.g. add `cache_control`),
> per-turn retries, streaming, and automatic compaction are all supported. It is
> **not** a black box.

**WHEN to use the Tool Runner:** almost every custom-tool agent. **WHEN NOT:** you
need a custom transport, request shapes the SDK can't build, per-token streaming the
runner doesn't support, or you can't take a beta dependency.

> ⚠️ **Tool Runner ≠ Claude Agent SDK.** They sound alike and are different products.
> The Tool Runner is a thin loop-driver inside the regular Anthropic SDK for tools
> *you* define. The Claude Agent SDK is Claude Code packaged as a library with
> built-in file/bash tools. Chapter 12 untangles this in full.

---

## 11.4 `tool_choice` and parallel tool use

**`tool_choice`** controls *whether* and *which* tool the model may use:

| `tool_choice` | Behaviour |
|---|---|
| `{"type": "auto"}` | Model decides (default) |
| `{"type": "any"}` | Model **must** use some tool |
| `{"type": "tool", "name": "x"}` | Model **must** use tool `x` |
| `{"type": "none"}` | Model may not use tools |

Add `"disable_parallel_tool_use": true` to any of these to force at most one tool per
turn.

**Parallel tool use is on by default.** A single assistant message can contain
several `tool_use` blocks — e.g. "compare the weather in Oslo and Bergen" may
produce two calls at once. Execute them (concurrently if you like) and return **all**
`tool_result` blocks in **one** user message.

> ⚠️ **The most common parallel-tool bug.** If you split those results across two
> user messages, you silently *train the model to stop making parallel calls* on the
> rest of the conversation. One assistant message of N tool calls → one user message
> of N tool results. Always.

---

## 11.5 Error handling in tool results

Tools fail. When one does, you do **not** drop the block or throw the whole request
away — you return a `tool_result` with `is_error: true` and a helpful message:

```python
try:
    out = run_tool(block.name, block.input)
    result = {"type": "tool_result", "tool_use_id": block.id, "content": out}
except Exception as e:
    result = {
        "type": "tool_result",
        "tool_use_id": block.id,
        "content": f"Error: {e}",
        "is_error": True,
    }
```

Claude reads the error and typically adapts — retries with different arguments, tries
a different tool, or asks the user for clarification. Two more disciplines:

- **Parse, never string-match.** On Opus 4.6+ and Fable 5, tool-call `input` JSON may
  escape Unicode or forward slashes differently. Always use the SDK's parsed
  `block.input` (or `json.loads`), never a substring check on the serialized text.
- **Trailing whitespace is preserved.** Modern models keep trailing newlines in
  string params that older models stripped. If you exact-match on tool inputs,
  normalise with `.strip()` on your side.

---

## 11.6 Strict tool use and structured outputs

Two features give you *machine-guaranteed* shapes.

**Strict tool use** — set `strict: true` as a top-level field on the tool definition
(not on `tool_choice`). The schema must set `additionalProperties: false` and list
`required`. The model's `tool_use.input` is then guaranteed to validate against the
schema exactly:

```python
tools = [{
    "name": "book_flight",
    "strict": True,
    "input_schema": {
        "type": "object",
        "properties": {
            "destination": {"type": "string"},
            "passengers": {"type": "integer", "enum": [1, 2, 3, 4]},
        },
        "required": ["destination", "passengers"],
        "additionalProperties": False,
    },
}]
```

**Structured outputs** — constrain the *response itself* to a JSON schema via
`output_config.format` (the old top-level `output_format` parameter is deprecated).
The SDK's `client.messages.parse()` validates for you:

```python
resp = client.messages.parse(
    model="claude-opus-4-8",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Extract: Jane Doe, jane@co.com, Enterprise plan"}],
    output_config={"format": {"type": "json_schema", "schema": SCHEMA}},
)
print(resp.parsed_output)  # a validated dict
```

> **TOKEN COST / TRADE-OFFS.** A new schema pays a one-time compilation cost on first
> use, then a 24-hour cache. Structured outputs are **incompatible** with citations
> (400) and with assistant prefills. If `stop_reason` is `refusal` or `max_tokens`,
> the output may not match the schema — always check `stop_reason` first.

Structured outputs are supported on Fable 5, Opus 4.8, Sonnet 5, and Haiku 4.5 (plus
some legacy models). This is the modern, robust replacement for the old trick of
prefilling an assistant turn with `{"` — which now 400s on the 4.6+ family anyway.

---

## 11.7 Server-side tools: web search, web fetch, code execution

Some tools run on **Anthropic's** infrastructure. You declare them; the model uses
them; the results come back as content blocks in the same response. There is **no
client-side execution loop** for these.

```python
tools = [
    {"type": "web_search_20260209", "name": "web_search"},
    {"type": "web_fetch_20260209", "name": "web_fetch"},
]
```

- **Web search** (`web_search_20260209`) — the model issues queries; Anthropic runs
  them and returns results with citations. The `_20260209` variant adds *dynamic
  filtering* (the model writes code under the hood to filter results before they hit
  context) on Opus 4.6+/Sonnet 4.6+. Older models use `web_search_20250305`.
- **Web fetch** (`web_fetch_20260209`) — retrieves the content of a URL **already
  present in the conversation**. It cannot browse to arbitrary new URLs.
- **Code execution** (`code_execution_20260521`) — runs Python in an isolated,
  sandboxed container (no internet, pandas/numpy/matplotlib pre-installed). Ideal for
  data analysis, chart generation, and file processing you don't want to host.

```python
resp = client.messages.create(
    model="claude-opus-4-8",
    max_tokens=4096,
    tools=[{"type": "code_execution_20260521", "name": "code_execution"}],
    messages=[{"role": "user", "content": "Mean and std of [1,2,3,4,5,6,7,8,9,10]?"}],
)
```

> **Two traps.** (1) The `_20260209` web tools have dynamic filtering built in — do
> **not** also declare a standalone `code_execution` tool, or you create a second
> execution environment that confuses the model. (2) Server-tool *errors* do not
> raise — they come back as an error object inside a `web_search_tool_result` /
> `web_fetch_tool_result` block (HTTP 200). For search, success `content` is a
> **list** and error `content` is an **object** — branch on that before indexing.

**WHY server-side tools matter:** they close the training-cutoff gap (Chapter 1) with
fresh, ground-truth data at request time, and they let the model *compute* rather
than guess — without you standing up a sandbox.

---

## 11.8 Streaming: mechanics and when to stream

A non-streaming request blocks until the whole response is generated, then returns
it. **Streaming** sends the response incrementally as Server-Sent Events (SSE). The
event sequence:

```mermaid
flowchart LR
    A[message_start] --> B[content_block_start]
    B --> C[content_block_delta ...]
    C --> D[content_block_stop]
    D --> E[message_delta<br/>stop_reason, usage]
    E --> F[message_stop]
```

Minimal TypeScript:

```typescript
const stream = client.messages.stream({
  model: "claude-opus-4-8",
  max_tokens: 64000,
  messages: [{ role: "user", content: "Write a long report." }],
});
for await (const event of stream) {
  if (event.type === "content_block_delta" && event.delta.type === "text_delta")
    process.stdout.write(event.delta.text);
}
const final = await stream.finalMessage();  // full Message, incl. usage
```

Use the SDK's `.finalMessage()` / `.get_final_message()` to collect the complete
message when you don't need per-event handling — don't hand-roll a Promise around
`.on()` events.

**WHEN streaming is mandatory:** any request with large `max_tokens`. Above ~16K
output tokens, a non-streaming request risks an SDK/HTTP timeout. Every current model
reaches 128K max output only *with* streaming (Haiku caps at 64K). If you ask for
big output without streaming, you'll hit a timeout, not a graceful error.

**WHEN streaming is optional but nice:** interactive UIs (chat, voice), long tool
loops where users want progress, and surfacing a "thinking…" panel (which needs
`display: "summarized"` — Chapter 2).

**WHEN NOT to stream:** short, non-interactive calls (classification, extraction) and
batch jobs where nobody is watching — the added event-handling complexity buys
nothing.

| | Non-streaming | Streaming |
|---|---|---|
| Latency to first token | High (whole response) | Low (first delta) |
| Large output (>16K) | Times out | Required |
| Code complexity | Lower | Higher (event handling) |
| Best for | Short, batch | Interactive, large output |

---

## 11.9 The token cost of tools

Tools are not free, and the cost is easy to overlook:

- **Every tool definition is in the prompt on every request.** Ten verbose tools
  with long descriptions and big schemas can add thousands of input tokens to *each*
  call in a loop.
- **Tool results are input tokens** on the next turn. A tool that returns a 50KB blob
  pays for that blob every subsequent turn it stays in context.
- **Server-side tools bill their own work** — code execution has an hourly
  container charge after a monthly free allowance; web search/fetch bill per use.

> **Levers.** Keep tool sets focused. Put stable tool definitions first so
> **prompt caching** (Chapter 22) covers them — but note that *adding or reordering*
> a tool mid-conversation invalidates the entire cache. For very large tool
> libraries, **tool search** loads only relevant schemas on demand and *appends*
> them (cache-preserving). We return to all of this in Part IV.

---

## Worked example: a two-tool support assistant

The task: answer billing questions using a `lookup_account` tool and, when the answer
depends on current policy, a `web_search`. We combine a custom tool (client-side) and
a server-side tool, run it through the Tool Runner, and gate the one destructive
action.

Design decisions, each tied to a principle in this chapter:
- `lookup_account` is a **dedicated custom tool**, not raw bash, because it needs a
  security boundary (it reads PII) and we want to gate and audit it.
- `web_search` is **server-side** — no execution loop, fresh policy data.
- We set `tool_choice: auto` (let the model decide) and keep **parallel tool use on**
  so it can look up the account and search policy in one turn.
- We use the **Tool Runner**, gating inside the tool function (return "manager
  approval required" instead of executing a refund) — no manual loop needed.
- We **stream** because it's an interactive chat surface.
- We keep both tool descriptions tight and put them first for **caching**.

The shape of the loop is exactly §11.2, but the SDK owns it; our only bespoke logic
is the approval gate living inside `issue_refund`, which returns a `tool_result`
telling the model a human must approve — the model then explains that to the user
rather than looping forever. This is the whole point of §11.3: control without
boilerplate.

---

## Summary

- A **tool** is a described function the model can *ask* you to run; you execute it
  and return the result. Definitions are `name` + `description` + JSON-schema
  `input_schema`, and the **description drives when it's called** — state the trigger.
- The **manual loop**: on `tool_use`, append assistant content verbatim, run tools,
  return all results in one user message, repeat until `end_turn`. The **Tool Runner**
  automates this for tools you define — prefer it; it still supports gates, logging,
  interception, and streaming.
- `tool_choice` = auto/any/tool/none. **Parallel tool use is default** — return all
  results in **one** message or you train the model out of it.
- Failed tools return `is_error: true`; never drop them. **Parse** tool inputs,
  never string-match.
- **Strict tool use** (`strict: true` + `additionalProperties: false`) and
  **structured outputs** (`output_config.format`) guarantee shapes.
- **Server-side tools** (web search, web fetch, code execution) run on Anthropic's
  infra with no client loop; watch the dynamic-filtering and error-block traps.
- **Stream** for large output (mandatory >16K) and interactive UIs; skip it for short
  batch calls.
- Every tool costs tokens on every request — keep sets focused and cache-friendly.

## Key takeaways
1. The description is the tool's user interface to the model — write the *when*.
2. One assistant turn of tool calls → one user turn of tool results.
3. Reach for the Tool Runner first; the manual loop is for control it can't give.
4. Tools are tokens: they sit in every request in the loop.

## Cheat sheet

| You want… | Reach for… |
|---|---|
| Automate the tool loop | **Tool Runner** (`client.beta.messages.tool_runner`) |
| Total control of the loop | Manual loop (append verbatim, match `tool_use_id`) |
| Force / forbid tool use | `tool_choice`: `any` / `tool` / `none` |
| At most one tool per turn | `disable_parallel_tool_use: true` |
| A failed tool | `tool_result` + `is_error: true` (never drop) |
| Guaranteed tool arguments | `strict: true` + `additionalProperties: false` |
| Guaranteed response JSON | `output_config.format` + `messages.parse()` |
| Fresh web data / URL content | `web_search_20260209` / `web_fetch_20260209` |
| Run Python you don't host | `code_execution_20260521` |
| Big output (>16K tokens) | **Stream** + `.finalMessage()` |

## Quiz (answers below)
1. What are the three required parts of a tool definition, and which most affects
   *when* the tool is called?
2. On `stop_reason == "tool_use"`, what two things must you append, and in how many
   user messages do parallel results go back?
3. Why is dropping a failed tool call worse than returning an error result?
4. Give one reason to keep the manual loop and one reason the Tool Runner is usually
   better.
5. You declared `web_search_20260209` and also `code_execution` — what's the risk?
6. Above roughly what `max_tokens` does streaming become mandatory, and why?

## Interview questions (what a strong answer covers)
1. **"Walk me through the tool-use loop."** — `tool_use` stop reason; append
   assistant content verbatim; execute; single user message with all `tool_result`s
   + matching IDs; loop to `end_turn`; `pause_turn` for server tools.
2. **"Tool Runner vs manual loop — when each?"** — Runner for almost all custom-tool
   agents; still supports gating/interception/streaming; manual only for custom
   transport/shapes or no-beta constraint. Not the Agent SDK.
3. **"How do you guarantee machine-readable output?"** — Strict tool use for
   arguments; structured outputs (`output_config.format`) for the response; check
   `stop_reason`; incompatibilities (citations, prefill).
4. **"What are server-side tools and their gotchas?"** — Run on Anthropic infra, no
   client loop; dynamic filtering conflict; errors as 200 blocks; `pause_turn`.
5. **"What do tools cost?"** — Definitions in every request; results as input tokens;
   server-tool billing; caching and tool search as mitigations.

## Practice exercises
1. **(Recall)** State the parallel-tool rule and the failure mode of breaking it.
2. **(Mechanism)** Explain why appending the assistant `content` *verbatim* matters
   when the turn contains tool calls.
3. **(Debugging)** Your agent stopped making parallel calls after working fine.
   Name the most likely cause and the fix.
4. **(Design)** You have a `delete_customer` action. Argue for making it a dedicated
   tool rather than exposing raw bash, in terms of gating and audit.
5. **(Trade-off)** A route runs a 6-tool loop 200K times/day. How would you cut its
   token bill without removing capability?
6. **(Judgment)** A teammate wants to hand-write the agentic loop "for control over
   approvals." Push back with the Tool Runner's capabilities.

## Mini-project — "Instrumented tool loop"
Build the manual loop from §11.2 with two tools. Log, per iteration: `stop_reason`,
number of `tool_use` blocks, and `usage` (input/output tokens). Run a query that
triggers parallel tool use and confirm both results go back in one message. Then port
it to the Tool Runner and add an approval gate on one tool *without* leaving the
runner. Compare lines of code and note what the runner removed. (This becomes the
skeleton of the agent you build in Chapter 12.)

---

### Quiz answers
1. `name`, `description`, `input_schema`. The **description** most affects *when* —
   state the trigger condition, not just the behaviour.
2. Append the assistant's full `content` **verbatim**, then execute tools and return
   **all** `tool_result` blocks in **one** user message.
3. Dropping it breaks the `tool_use`/`tool_result` pairing (each result must carry
   the matching `tool_use_id`) and leaves the model blind to the failure; an error
   result lets it adapt.
4. Keep manual: custom transport / request shapes the SDK can't build / no beta
   dependency. Runner better: removes boilerplate, still supports gates, interception,
   result modification, streaming, compaction.
5. The `_20260209` web tools have dynamic filtering (code execution) built in;
   declaring a second `code_execution` tool creates a competing execution environment
   that confuses the model.
6. ~16K tokens — non-streaming requests risk SDK/HTTP timeouts above that, and 128K
   output is reachable only with streaming.

---

**Next:** Chapter 12 — *Claude Agent SDK & Managed Agents*, where the tool-use loop
of this chapter becomes a full agent, and we map the four distinct ways to build one
— manual loop, Tool Runner, Managed Agents, and the Claude Agent SDK — onto the
harness-vs-deployment question that decides which you should reach for.
