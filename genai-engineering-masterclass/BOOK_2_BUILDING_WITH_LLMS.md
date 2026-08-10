# Generative AI Engineering Masterclass
## Book 2 — Building With LLMs: Prompt Engineering, Fine-tuning, Function/Tool Calling, MCP, AI SDKs, AI APIs

**Grounding note:** Function/Tool Calling is real and excellent here —
`packages/shared/src/llm/tools.ts` and `LLMProvider.ts` are quoted directly, not paraphrased.
Prompt engineering technique is illustrated using this repo's real tool description text.
MCP, AI SDKs, and fine-tuning are 🌐 general pattern — this repo doesn't run an MCP server or
fine-tune a model, though notably, **the tool you're reading this document through right now
is itself an MCP-based agent** — the MCP section is written with that direct, lived context.

---

## Production Story
An LLM is asked to extract a patient's chief complaint from a transcript. Without careful
prompting, it occasionally **invents** plausible-sounding details the transcript never
actually said — a hallucinated symptom, a guessed phone number. For a clinical tool, this
isn't a quirky AI mistake, it's a patient-safety and liability problem. **This repo's own tool
schema solves this at the prompt-engineering layer, not just the validation layer** — Part I
below is built entirely around how.

## The Business Problem
"Just call the API" is the easy 10% of building with LLMs. The other 90% — getting reliable,
structured, grounded output; deciding when a bigger model or fine-tuning is actually worth the
cost; giving a model safe, scoped access to real tools and data — is where production AI
systems succeed or fail. This book is that 90%.

---

# Part I — Prompt Engineering: Technique, Grounded in Real Production Text

## Real production example — hallucination-resistant instructions embedded in a tool schema
```ts
// packages/shared/src/llm/tools.ts
export const SOAP_TOOL: LLMToolDef = {
  name: "generate_soap_note",
  description:
    "Generate a structured SOAP clinical note from the provided transcript. " +
    "All fields must be grounded in the transcript. Return null for any field " +
    "not mentioned. Do not infer, expand, or guess.",
  ...
```
**Four real prompt-engineering techniques, all present in this one string:**
1. **Explicit grounding instruction** ("must be grounded in the transcript") — directly
   targets the model's tendency to produce plausible-sounding but unsupported content,
   naming the failure mode it should avoid, not just describing the task positively.
2. **An explicit "don't know" escape hatch** ("Return null... Do not infer, expand, or
   guess") — models pushed to always produce a confident-sounding value, with no sanctioned
   way to say "not present," are measurably more likely to hallucinate one. Giving the model a
   safe, valid output for "the information isn't there" reduces the pressure to invent
   something.
3. **Negative instruction, stated directly** ("Do not infer, expand, or guess") — a real,
   deliberate technique: telling a model what *not* to do, specifically for the failure modes
   you've actually observed, is more effective than only describing desired behavior.
4. **Field-level instructions**, not just a top-level prompt:
```ts
patient_info: {
  description:
    "Demographic details the patient/doctor stated aloud... Low-yield by design: " +
    "only fill a field if it was actually said... never guess. This only ever " +
    "backfills a currently-empty field... it can never overwrite what's already on file.",
```
**Each field carries its own grounding instruction**, scoped to that field's specific risk —
this is prompt engineering applied at the schema level, not just as one instruction block at
the top, and it's a genuinely more precise technique than a single generic "be accurate"
instruction covering every field uniformly.

## Standard techniques, briefly
- **Few-shot prompting** — including 2-3 worked examples of input→output directly in the
  prompt, letting the model pattern-match the desired format/style rather than inferring it
  from a description alone. Most valuable when the desired output has a specific, non-obvious
  shape.
- **Chain-of-thought** — instructing the model to reason step-by-step before giving a final
  answer ("think through this before responding") — measurably improves accuracy on tasks
  requiring multi-step reasoning, at the cost of more output tokens (and therefore cost/latency).
- **System prompts vs user prompts** — the system prompt sets persistent behavior/persona/
  constraints for the whole conversation; user prompts are the per-turn actual request. Put
  stable rules (this repo's grounding instructions) in the system layer or the tool schema
  (as shown above) rather than repeating them in every user message.

## Common mistakes
- **Positive-only instructions with no stated failure mode** — "be accurate" is far weaker
  guidance than "do not infer, expand, or guess," because the latter names the specific
  behavior actually being observed and prevented.
- **One generic instruction covering a structured output's many fields** instead of
  field-level grounding, as this repo's own schema demonstrates doing correctly.
- **Not giving the model a valid "I don't know" output** — forces it to always produce
  *something* plausible-looking, even when nothing grounded exists to produce.

## Mental model
**A prompt is a specification, not a suggestion — the more precisely it names both the
desired behavior AND the specific failure mode it's meant to prevent, the less the model has
to guess at your actual intent.** This repo's tool schema is a strong example of a
specification, not a vague ask.

## Cheat sheet
```
Explicit grounding instruction → names the hallucination risk directly, doesn't just ask for accuracy
"Return null, don't guess" → a valid escape hatch reduces pressure to invent plausible content
Negative instructions ("do not X") → effective for known, specific failure modes
Field-level instructions → more precise than one generic top-level instruction
Few-shot → worked examples for non-obvious desired format/style
Chain-of-thought → step-by-step reasoning, better accuracy, more tokens/cost
```

## Exercises
1. Read `packages/shared/src/llm/tools.ts`'s full `SOAP_TOOL` definition. Find one more field
   with a scoped, specific grounding instruction and explain what hallucination risk it's
   preventing.
2. Take a generic instruction ("summarize this document accurately") and rewrite it using this
   repo's own technique: name the specific failure mode, add an explicit "don't know" escape
   hatch, and make it field-specific if the output is structured.

---

# Part II — Fine-tuning: When It's Actually Worth It 🌐

## The decision, restated as a real tradeoff table
| Approach | Cost to set up | Best for |
|---|---|---|
| **Prompt engineering** | Near zero | Most tasks — start here, always |
| **RAG** | Moderate (retrieval infra) | Needing current/private knowledge the model wasn't trained on |
| **Fine-tuning** | High (data curation, training, evaluation, ongoing maintenance) | A specific behavior/format/style prompt engineering genuinely can't reach reliably, at real scale/volume justifying the cost |

**The order matters, and it's not arbitrary** — fine-tuning is the most expensive, least
flexible option (a fine-tuned model is frozen at training time; RAG's knowledge updates by
just changing what's indexed; a prompt's behavior updates by just editing text) — so it should
be the **last** resort, only after prompt engineering and RAG have genuinely been tried and
found insufficient for the specific, measured problem.

## What fine-tuning actually changes
Full fine-tuning updates a model's weights directly on a custom dataset — expensive, and risks
**catastrophic forgetting** (degrading general capability while specializing). **LoRA**
(Low-Rank Adaptation) trains a small number of additional parameters alongside the frozen base
model — far cheaper, faster, and composable (multiple LoRA adapters can be swapped for
different specialized behaviors on top of the same base model) — the practical default when
fine-tuning genuinely is the right call.

## Common mistakes
- **Reaching for fine-tuning to "teach the model new facts"** — that's RAG's job; fine-tuning
  is for teaching a *behavior* or *format*, not injecting current/private factual knowledge,
  which a frozen fine-tuned model can't keep current anyway.
- **Skipping prompt engineering and RAG entirely** and going straight to fine-tuning for a
  problem either would have solved at a fraction of the cost and iteration speed.

## Mental model
**Prompt engineering is giving someone instructions for one task. RAG is handing them the
right reference book for the question. Fine-tuning is sending them back to school for a
semester — powerful, but the most expensive and slowest way to change behavior, and the wrong
first move for most problems.**

## Cheat sheet
```
Try in order: prompt engineering → RAG → fine-tuning (cost and rigidity increase each step)
Fine-tuning = for BEHAVIOR/FORMAT, not for current/private facts — that's RAG's job
LoRA → cheap, composable, the practical default when fine-tuning is genuinely warranted
```

## Exercise
For this repo's SOAP-note generation task, explain why prompt engineering (the actual chosen
approach) was almost certainly the right call over fine-tuning — what would fine-tuning have
cost that prompt engineering + Zod validation didn't?

---

# Part III — Function/Tool Calling: A Real, Working Implementation

## The provider-neutral abstraction — this repo's real architecture
```ts
// packages/shared/src/llm/tools.ts
/**
 * Provider-neutral tool/function-call definitions... JSON Schemas mirror the
 * Zod schemas in ../schemas/soap.ts, written in Anthropic `tool_use` dialect;
 * callers translate to their provider's schema dialect at call time (e.g.
 * `toGeminiSchema`)...
 */
```
**This is the exact same Strategy pattern as the ASR provider abstraction**
(`OOD_LLD_MASTERY.md`) — one canonical tool schema, defined once in a neutral dialect,
translated per-provider at the call site. Every LLM vendor's function/tool-calling API accepts
a schema in a *slightly* different shape (Anthropic's `tool_use`, OpenAI's `function calling`,
Gemini's `functionDeclarations`) despite the underlying concept being identical everywhere —
this repo picked one dialect as the source of truth and translates outward, rather than
maintaining three separately-drifting schema definitions.

## The mechanism, generally
1. You send the model a prompt **plus** a list of available tools (name, description,
   parameter schema)
2. Instead of (or alongside) a text response, the model can return a **structured call**:
   "call `generate_soap_note` with these arguments"
3. **The model does not execute anything** — it only proposes a call; your code is
   responsible for actually running it and (usually) returning the result back to the model
   for a follow-up turn
4. This repo's own architecture then Zod-validates the model's proposed arguments before ever
   trusting them (`RESUME_DEFENSE_PACK.md` claim 3) — the tool schema is a **hint** to the
   model about the desired shape, never a guarantee, which is exactly why the validation layer
   still exists downstream of it.

## Common mistakes
- **Trusting a tool call's arguments as pre-validated** just because a JSON schema was
  provided — the schema constrains what the model is *likely* to produce, not what it's
  *guaranteed* to produce; this repo's Zod-validate-before-database discipline is the correct
  response to that gap.
- **Maintaining separate, hand-written tool schemas per provider** instead of one canonical
  definition translated at the call site — invites exactly the kind of definitional drift a
  shared source-of-truth pattern (this repo's own approach) prevents.
- **Not handling the case where the model chooses NOT to call a tool** when you expected it
  to, or calls the wrong one — a real, observed failure mode any production tool-calling
  system needs an explicit path for, not an assumed-away edge case.

## Mental model
**A tool schema is a menu you hand the model — it decides what to order, but the kitchen
(your own code) is what actually cooks the meal and checks the order makes sense before
starting. The model choosing an item off the menu doesn't mean the kitchen trusts it blindly.**

## Cheat sheet
```
Tool schema → describes available functions; the model PROPOSES a call, never executes it
One canonical schema dialect, translated per-provider → avoids drift across 3+ hand-maintained copies
ALWAYS validate proposed arguments server-side (Zod or equivalent) — the schema is a hint, not a guarantee
```

## Exercise
Read `LLMProvider.ts`'s `generateStructured()` method. Trace what happens if the model's
returned arguments fail Zod validation — does this repo retry, fail the request, or something
else? Connect this to `RESUME_DEFENSE_PACK.md` claim 3's answer.

---

# Part IV — MCP (Model Context Protocol) 🌐

## What it is, and why it exists
A standardized protocol for connecting an LLM-based agent to **tools and data sources** —
before MCP, every agent framework/vendor had its own bespoke way of wiring up tools, meaning a
tool built for one agent couldn't be reused in another without rewriting its integration
layer. MCP defines a common client-server protocol: an **MCP server** exposes tools/resources
in a standard shape; any **MCP client** (an agent runtime) that speaks the protocol can
discover and call them, regardless of which vendor built either side.

## A directly lived example — this very session
The tool-calling infrastructure you're reading this document through is itself MCP-based —
tools like a documentation server or a browser-automation server connect via this exact
protocol, discoverable and callable by the agent without either side needing custom,
one-off integration code. **This is the concrete value MCP delivers**: a tool built once, as
an MCP server, works with any MCP-compatible agent — the same "write once, integrate
everywhere" value proposition as a REST API standardizing how services talk to each other,
applied to the agent-tool boundary specifically.

## The architecture, briefly
- **MCP Server** — exposes **tools** (callable functions), **resources** (readable data, like
  files or API responses), and **prompts** (reusable prompt templates) over a standard
  interface
- **MCP Client** — the agent runtime, which discovers what a connected server offers and
  decides when to call it, the same tool-calling loop from Part III, just with the tool's
  *definition* now coming from a standardized external protocol instead of being hand-defined
  inline
- **Transport** — typically stdio (a local subprocess) or HTTP/SSE (a remote server) — the
  protocol is transport-agnostic

## Why this matters architecturally, connecting back to Part III
MCP is, structurally, **the same tool-definition problem this repo already solved internally**
(one canonical schema, translated per-consumer) — generalized into an actual industry
standard instead of one repo's internal convention. Recognizing that connection — "this repo
already independently arrived at the pattern MCP formalizes industry-wide" — is a genuinely
strong thing to be able to say in an interview about system design instincts.

## Common mistakes
- **Confusing an MCP server with the LLM itself** — MCP servers don't run any model; they
  expose tools/data. The model (accessed via a separate API) is what decides when to call
  them, exactly as in Part III's non-MCP tool-calling flow.
- **Building a new one-off integration for every agent framework** instead of building one MCP
  server once — exactly the fragmentation problem MCP exists to eliminate.

## Mental model
**MCP is USB for AI tools — before it, every tool needed a custom cable for every agent it
connected to; MCP standardizes the port, so a tool built once plugs into anything that speaks
the protocol.**

## Cheat sheet
```
MCP Server → exposes tools/resources/prompts over a standard protocol
MCP Client → the agent runtime, discovers and calls what a server offers
Transport: stdio (local subprocess) or HTTP/SSE (remote) — transport-agnostic
Solves: fragmented, one-off tool integrations across different agent frameworks/vendors
```

## Exercise
Design an MCP server for this repo's own job queue (`apps/api/src/lib/jobs.ts`) — what tools
would it expose (e.g., "check job status," "retry a failed job")? What would need to be true
of the arguments/response schema for an agent to use it safely, connecting back to Part III's
validation discipline?

---

# Part V — AI SDKs & AI APIs 🌐

## The landscape, briefly, by what problem each layer solves
- **Raw provider SDKs** (`@google/genai`, Anthropic's SDK, OpenAI's SDK) — the thinnest
  layer, direct API access, provider-specific shapes. This repo's own `LLMProvider` abstract
  base class (`OOD_LLD_MASTERY.md`) is exactly a hand-rolled version of what a
  provider-agnostic SDK exists to give you for free.
- **Orchestration frameworks** (LangChain, LlamaIndex) — add chaining, memory, retrieval
  integration, agent loops on top of raw provider access. Real value for complex multi-step
  pipelines; real cost in added abstraction and a framework-specific mental model to learn —
  the same minimalist-vs-opinionated tradeoff from `backend-engineering-masterclass` applied
  to the AI layer.
- **The Vercel AI SDK** — specifically strong for streaming structured output into a frontend
  UI incrementally — a different specialization (frontend integration) than LangChain's
  backend-orchestration focus.

## API mechanics that matter regardless of SDK
- **Streaming** — tokens returned incrementally as generated, not all at once — essential for
  perceived latency in a chat UI (`AI_SYSTEMS_DEEPDIVE.md` already covers why, generally)
- **Structured output modes** — some providers offer a native "JSON mode" or schema-constrained
  decoding, distinct from function/tool calling (Part III) — constrained decoding is a stronger
  guarantee (the *sampling process itself* is restricted to valid JSON) than a tool schema
  (which is a hint the model tends to follow); still worth validating server-side regardless,
  per this repo's own consistent discipline.
- **Rate limits and retries** — provider APIs enforce their own rate limits independent of
  your own (this repo's own middleware); a production system needs retry/backoff on the
  *provider* call specifically, distinct from any rate limiting you apply to your own users.

## Common mistakes
- **Reaching for a heavy orchestration framework for a simple, single-call use case** — the
  same "no unrequested abstraction" instinct from `OOD_LLD_MASTERY.md`, applied to AI tooling.
- **Confusing constrained decoding ("JSON mode") with tool/function calling** — related, but
  distinct mechanisms with different guarantee strength; know which one a given provider
  feature actually is before promising a team a specific reliability level.
- **Not handling the provider API's own rate limits separately from your own application's**
  — a burst of legitimate user traffic can trigger the *provider's* 429, a different failure
  mode than your own rate limiter (`backend-engineering-masterclass` Book 1) rejecting a request.

## Mental model
**A raw SDK is a stick shift — full control, more to manage yourself. An orchestration
framework is an automatic transmission — less to think about, less control over the specific
gear at any moment.** Neither is universally correct; the choice tracks how much the specific
task actually needs the framework's abstractions.

## Cheat sheet
```
Raw SDK → thinnest layer, most control, this repo's own LLMProvider is a hand-rolled version
LangChain/LlamaIndex → orchestration, real value for complex pipelines, real abstraction cost
Streaming → incremental tokens, essential for chat UI perceived latency
Constrained decoding ("JSON mode") → stronger guarantee than tool schemas, still validate server-side
Provider rate limits ≠ your own app's rate limits — handle both, separately
```

## Exercise
This repo built its own `LLMProvider` abstraction rather than adopting LangChain. Using the
minimalist-vs-opinionated framework from `backend-engineering-masterclass`, argue both sides:
when would LangChain's added structure have been worth it here, and why wasn't it, at this
repo's actual scale?

---

# Series Roadmap
- Book 1 — LLM Fundamentals
- **Book 2 (this book)** — Building With LLMs
- **Book 3** — Production AI Systems: RAG/evaluation/cost frameworks, guardrails, AI security
