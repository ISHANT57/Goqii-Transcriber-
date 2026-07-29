# Chapter 12 — Claude Agent SDK & Managed Agents

> **Part III — Building with Claude · Chapter 12 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Define what an **agent** is — a loop over tools in pursuit of a goal — and say
   precisely what turns the tool-use loop of Chapter 11 into one.
2. Enumerate the **four ways to build an agent** on Claude and place each on the
   **harness-vs-deployment** grid that actually distinguishes them.
3. Explain **Managed Agents** end to end: the Agent → Session → Environment →
   Container flow, versioning, the event stream, and when it's the right tool.
4. Distinguish the **Claude Agent SDK** — a separate, batteries-included product —
   from the API Tool Runner, and stop conflating them.
5. **Choose** among the four approaches from requirements, using a decision table.

## Prerequisites
- Chapter 11 (tool definitions, the tool-use loop, the Tool Runner, server-side
  tools, streaming).
- Chapters 1–2 (models, effort, the plan/execute/reflect/critique moves).

## Estimated study time
- **Reading:** 65–80 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P12.1** — Take your Chapter 11 Tool Runner loop and re-frame it as an agent:
  give it a goal, a small tool set, and a termination condition; run it unattended
  on a multi-step task.
- **P12.2** — Stand up a minimal Managed Agent: create an Agent, an Environment, a
  Session, stream its events to your console, and answer one custom-tool call.

## Exercises
Six, from recall to a build-vs-buy design decision.

## Common mistakes this chapter inoculates against
- Conflating the **Tool Runner** with the **Claude Agent SDK** (different products).
- Putting `model`/`system`/`tools` on a Managed Agents **session** instead of the
  **agent** (they live on the agent).
- Calling `agents.create()` on every run, accumulating orphaned agents.
- Reaching for Managed Agents when a single API call or a workflow would do.
- Assuming "agent" always means "autonomous" — most tasks don't need one.

---

## 12.1 What an agent is (and isn't)

Chapter 11 gave us a loop: the model asks for a tool, we run it, we feed the result
back, repeat. An **agent** is that loop plus two things:

> **Agent = a goal + a loop that calls tools and decides its own next step until the
> goal is met.**

The distinguishing feature is **who decides the control flow.** In a *workflow*,
your code decides the order of steps ("summarise, then classify, then route"). In an
*agent*, the *model* decides — it plans, picks a tool, reads the result, and chooses
the next action, looping until it judges the goal done (`end_turn`). The four
cognitive moves from Chapter 2 — plan, execute, reflect, critique — are exactly what
runs inside that loop.

**Should you even build an agent?** Agents cost more (many model calls), run longer,
and are harder to make correct. Check four criteria first:

| Criterion | Question |
|---|---|
| Complexity | Is the task multi-step and hard to fully specify up front? |
| Value | Does the outcome justify higher cost and latency? |
| Viability | Is Claude actually capable at this task type? |
| Cost of error | Can mistakes be caught and recovered (tests, review, rollback)? |

A "no" on any of these argues for a simpler tier — a single call or a coded
workflow. *Extract the title from this PDF* is not an agent task. *Turn this design
doc into a reviewed pull request* is.

---

## 12.2 The four ways to build an agent

Here is the mental model that keeps everything straight. Two independent questions
separate the four approaches:

- **Who supplies the harness** — the agent loop plus context management?
- **Who supplies the deployment** — the infrastructure the agent and its tools run
  on?

```mermaid
flowchart TD
    A[Need an agent] --> B{Who owns the loop?}
    B -- I write it --> C[1. Manual loop]
    B -- SDK drives it, my tools --> D[2. Tool Runner]
    B -- Anthropic hosts loop + sandbox --> E[3. Managed Agents]
    B -- Claude Code as a library --> F[4. Claude Agent SDK]
    C --> G[I host & deploy]
    D --> G
    F --> G
    E --> H[Anthropic hosts & deploys]
```

| # | Approach | You write | Harness & deployment | Tools available |
|---|---|---|---|---|
| 1 | **Manual loop** | The `while stop_reason=="tool_use"` loop | You build the harness; you host | Only tools you define |
| 2 | **Tool Runner** | Just the tool functions | SDK supplies the loop (**harness only**); you host | Only tools you define |
| 3 | **Managed Agents** | Agent config + your tool results | Anthropic supplies harness **and** a per-session sandbox | Hosted sandbox (bash/files/code) + Skills/MCP + your tools |
| 4 | **Claude Agent SDK** | A prompt + options | SDK supplies the Claude Code harness + built-in tools (**harness only**); you host | Built-in Read/Write/Edit/Bash/Glob/Grep/WebSearch + MCP + subagents |

The key insight: **1, 2, and 4 all leave deployment to you.** Only **3 (Managed
Agents)** adds managed deployment. That's why the Tool Runner and the Agent SDK are
so easily confused — both are *harness-only*. The difference between them is the
*scope* of the harness: the Tool Runner loops over tools *you* define with no
built-in tools; the Agent SDK is the full Claude Code harness with file/bash tools
baked in.

Approaches 1–3 are built with the standard Anthropic API/SDK. Approach 4 is a
separate library with its own docs. We covered 1 and 2 in Chapter 11; this chapter is
about 3 and 4, and how to choose.

---

## 12.3 Managed Agents: Anthropic hosts the whole thing

**Managed Agents** is the option where Anthropic runs the agent loop *and* hosts a
per-session container where the agent's tools execute — bash, file operations, code.
You don't write the loop and you don't run the sandbox. You create a persisted,
versioned **Agent**, then start **Sessions** that reference it, and you drive each
session through an event stream.

### The four concepts

| Concept | Endpoint | What it is |
|---|---|---|
| **Agent** | `/v1/agents` | Persisted, versioned config: `model`, `system`, `tools`, `mcp_servers`, `skills`. Created **once**. |
| **Session** | `/v1/sessions` | One stateful run. References an agent by ID + an environment. Produces an event stream. |
| **Environment** | `/v1/environments` | Template for provisioning containers (networking, packages). Reusable. |
| **Container** | — | The isolated workspace where the agent's *tools* execute. The loop runs on Anthropic's orchestration layer and acts on the container via tool calls. |

```mermaid
flowchart LR
    A[Agent config<br/>model, system, tools] --> L[Anthropic orchestration<br/>agent loop]
    L -- tool calls --> C[Container<br/>bash, files, code]
    E[Environment template] --> C
    S[Session] --> C
    S <-->|event stream| U[Your app]
```

### The mandatory flow: Agent once, Session every run

```python
# 1. Create the agent ONCE — store the ID (config file, env var, DB)
agent = client.beta.agents.create(
    name="Coding Assistant",
    model="claude-opus-4-8",
    system="You are a careful coding agent.",
    tools=[{"type": "agent_toolset_20260401"}],   # bash, read, write, edit, grep, web
)

# 2. Start a session EVERY run — it only takes a pointer to the agent
session = client.beta.sessions.create(
    agent=agent.id,                # string shorthand → latest version
    environment_id=env.id,
)
```

> ⚠️ **`model`, `system`, and `tools` live on the AGENT, never the session.** The
> session takes only a *pointer* (`agent=agent.id` or `{type:"agent", id, version}`).
> If you're about to put a system prompt on `sessions.create()`, stop — it belongs on
> `agents.create()`.

> ⚠️ **Agent ONCE, not every run.** `agents.create()` is a setup step. Calling it at
> the top of your hot path accumulates orphaned agent objects, pays create latency
> for nothing, and defeats versioning. Store the returned ID and reuse it. The
> recommended production pattern is to define the agent as version-controlled YAML and
> apply it with the `ant` CLI (control plane), while your application code only
> creates sessions (data plane).

### Why agents are separate objects: versioning

Each update to an agent (`POST /v1/agents/{id}`) creates a new immutable **version**.
Sessions pin to a version at creation time. That buys you:

- **Reproducibility** — pin a session to a known-good config.
- **Safe iteration** — tweak the agent without breaking running sessions.
- **Rollback** — if a new prompt regresses, pin new sessions back to the old version.

None of that works if you recreate the agent every run.

### Sessions, events, and the container

A session moves through `rescheduling → running ↔ idle → terminated`. You interact
with it by **sending events** (`user.message`, `user.custom_tool_result`,
`user.interrupt`) and **receiving events** — the primary way is to **stream** the SSE
event feed (`agent.message`, `agent.tool_use`, `agent.custom_tool_use`,
`session.status_idle`, `session.status_terminated`, …).

```python
stream = client.beta.sessions.events.stream(session.id)     # open FIRST
client.beta.sessions.events.send(session.id, events=[
    {"type": "user.message", "content": [{"type": "text", "text": "Refactor auth.py"}]},
])
for event in stream:
    if event.type == "agent.message":
        ...            # render text
    elif event.type == "session.status_idle":
        if event.stop_reason.type != "requires_action":
            break      # terminal; requires_action means it's waiting on you
```

Practical rules the docs are emphatic about:
- **Open the stream before sending the kickoff** — the stream only delivers events
  emitted after it opens; stream-after-send loses the early ones.
- **Break on idle only with a terminal `stop_reason`** — a session goes idle
  transiently (between parallel tools, awaiting a tool confirmation). Break on
  `session.status_terminated`, or `idle` when `stop_reason` isn't `requires_action`.
- **SSE has no replay** — on reconnect, fetch history via `events.list()` and dedupe
  by event ID, or you silently miss the gap.

The container also gives you built-ins the API-only approaches don't: **compaction**
and **prompt caching** are automatic; **files and GitHub repos** mount as session
resources; **memory stores** persist across sessions; **MCP** credentials attach via
vaults; and **scheduled deployments** fire sessions on a cron cadence with no
client-side scheduler.

### WHEN to use Managed Agents

- You want Anthropic to run the loop *and* host the per-session workspace.
- You need persisted, versioned agent configs.
- Long-running, multi-turn sessions with file mounts, Skills, or MCP.
- Scheduled/autonomous runs ("every night at 8pm").

**WHEN NOT:** you want to host the compute yourself or run a custom tool runtime
(use the Tool Runner), or the task is a single call / coded workflow. It's also beta
and not available on Bedrock/Vertex/Foundry.

> **ADVANTAGES:** no loop code, no state files, no scheduler, no sandbox to secure.
> **DISADVANTAGES:** less control over the runtime; a bigger, beta platform surface;
> provider-limited. **TOKEN COST:** inference inside a session draws on your normal
> token limits, but compaction and caching are handled for you. **TRADE-OFF:** you
> trade runtime control for the least *code you own* — which, for a hosted,
> scheduled, or memory-backed agent, is usually the simplest option overall.

---

## 12.4 The Claude Agent SDK: Claude Code as a library

The **Claude Agent SDK** (`claude-agent-sdk` / `@anthropic-ai/claude-agent-sdk`) is a
**separate product** — it is Claude Code (Anthropic's coding agent) packaged as a
library. You call `query(prompt, options)` and it drives a full agent loop with
**built-in tools**: file Read/Write/Edit, Bash, Glob, Grep, WebSearch/WebFetch, plus
MCP servers, subagents, hooks, permissions, and sessions.

Crucially, the Agent SDK is **harness-only, like the Tool Runner — you host and
deploy it.** The difference is scope: the Tool Runner loops over tools *you* define
and ships no built-in tools; the Agent SDK is the whole Claude Code harness with a
batteries-included tool set.

> ⚠️ **Tool Runner ≠ Claude Agent SDK — the single most confused pair in this space.**
>
> | | Tool Runner | Claude Agent SDK |
> |---|---|---|
> | Package | Regular Anthropic SDK (`anthropic`) | Separate (`claude-agent-sdk`) |
> | Entry point | `client.beta.messages.tool_runner` | `query(prompt, options)` |
> | Built-in tools | **None** (you supply every tool) | Read/Write/Edit/Bash/Glob/Grep/Web + more |
> | Sandbox | None (you host) | None (you host) |
> | What it is | A loop-driver over your tools | Full Claude Code harness |
>
> Both are harness-only. Neither provides managed deployment — that's Managed Agents.

**WHEN to use the Agent SDK:** you want a batteries-included coding/filesystem agent
— reading and editing a repo, running commands, searching code — running on **your
own** infrastructure. It is the fastest path to "an agent that works on my files and
shell." This book covers the API and Managed Agents; the Agent SDK has its own
documentation.

---

## 12.5 Choosing among the four

Work from the two questions, then the specifics.

```mermaid
flowchart TD
    A[Do you even need an agent?] -- no --> W[Single call or coded workflow]
    A -- yes --> B{Should Anthropic host<br/>the loop AND sandbox?}
    B -- yes --> MA[Managed Agents]
    B -- no --> C{Want a batteries-included<br/>coding/filesystem agent?}
    C -- yes --> SDK[Claude Agent SDK]
    C -- no --> D{Want to hand-write the loop?}
    D -- no --> TR[Tool Runner]
    D -- yes --> ML[Manual loop]
```

| If you… | Use… |
|---|---|
| Have a single, specifiable task | **Not an agent** — one call or a workflow |
| Want a custom-tool agent without loop boilerplate | **Tool Runner** |
| Need control the runner can't give (transport, shapes) | **Manual loop** |
| Want Anthropic to host the loop + a per-session sandbox | **Managed Agents** |
| Need versioned configs, scheduled runs, file/MCP mounts | **Managed Agents** |
| Want a batteries-included coding agent on your infra | **Claude Agent SDK** |
| Must run on Bedrock/Vertex/Foundry | **API + Tool Runner** (Managed Agents unsupported there) |

The professional default mirrors Chapter 1's model-choice discipline: **start at the
simplest tier that plausibly works.** Most "agent" ideas are actually a single call
or a coded workflow. When you truly need model-driven control flow, the Tool Runner
covers most custom-tool cases; escalate to Managed Agents when you want the hosting
and versioning, and to the Agent SDK when you want the Claude Code tool set on your
own machines.

---

## Worked example: the same goal, three ways

Goal: *"Every morning, read yesterday's error logs from our repo, summarise the top
three recurring failures, and open a GitHub issue for each."*

- **As a Tool Runner agent (you host):** define `read_logs`, `create_issue` tools;
  run the runner on a cron *you* operate; you host the compute, own the scheduler,
  and store any state. Most code, most control.
- **As a Managed Agent (Anthropic hosts):** create one Agent (model + system +
  `agent_toolset` + GitHub MCP), then a **scheduled deployment** with a cron
  expression and an initial `user.message`. Each firing spins a session, mounts the
  repo, does the work in the sandbox, and opens issues via MCP. No scheduler code, no
  sandbox to secure — the least code you own.
- **As a Claude Agent SDK job (you host):** `query("summarise yesterday's errors and
  file issues", options)` with the built-in Bash/Read tools plus a GitHub MCP server,
  driven by your own cron. Batteries-included tools, but you host and schedule.

Same goal; the choice is about *who runs the loop and the infrastructure*, not about
capability. That is the entire lesson of the harness-vs-deployment split.

---

## Summary

- An **agent** is a goal plus a loop where the *model* chooses the next step until
  done. Ask the four "should I build an agent?" questions first — most tasks are a
  single call or a workflow.
- There are **four ways** to build one, separated by **who supplies the harness** and
  **who supplies the deployment**: manual loop, Tool Runner, Managed Agents, Claude
  Agent SDK. Only **Managed Agents** provides managed deployment.
- **Managed Agents:** create a versioned **Agent** once, start **Sessions** that
  reference it, drive them via an **event stream**; tools execute in a per-session
  **Container**. `model`/`system`/`tools` live on the agent. Best when you want
  hosting, versioning, long sessions, file/MCP mounts, or scheduled runs.
- The **Claude Agent SDK** is a *separate* product — Claude Code as a library with
  built-in file/bash tools — and, like the Tool Runner, is **harness-only (you
  host).** Do not conflate the two.
- **Choose** from the two questions and the decision table; default to the simplest
  approach that works.

## Key takeaways
1. Agent = goal + model-driven loop. Not every task needs one.
2. Harness vs deployment is the axis that distinguishes the four approaches.
3. Managed Agents = harness **and** deployment; Tool Runner and Agent SDK = harness
   only.
4. In Managed Agents, the config lives on the agent; create it once, reference it
   forever.

## Cheat sheet

| Situation | Approach |
|---|---|
| Fully specifiable task | Single call / workflow (no agent) |
| Custom-tool agent, minimal code | Tool Runner |
| Custom transport / request shapes | Manual loop |
| Hosted loop + sandbox + versioning + schedule | Managed Agents |
| Batteries-included coding agent on your infra | Claude Agent SDK |
| Bedrock / Vertex / Foundry | API + Tool Runner |
| Managed Agents flow | Agent (once) → Session (every run) → stream events |
| Break the event loop | On `terminated`, or `idle` with non-`requires_action` stop |

## Quiz (answers below)
1. In one sentence, what turns a tool-use loop into an agent?
2. Which of the four approaches provides *managed deployment*, and what does that
   mean?
3. In Managed Agents, where do `model`, `system`, and `tools` live — agent or
   session?
4. Why is calling `agents.create()` on every run an anti-pattern?
5. State the one-line difference between the Tool Runner and the Claude Agent SDK.
6. When must you *not* break your event loop on `session.status_idle`?

## Interview questions (what a strong answer covers)
1. **"What is an agent, and when shouldn't you build one?"** — Goal + model-driven
   loop; the four criteria (complexity, value, viability, cost of error); most tasks
   are a call or workflow.
2. **"Name the four ways to build a Claude agent and the axis that separates them."**
   — Manual loop, Tool Runner, Managed Agents, Agent SDK; harness vs deployment; only
   Managed Agents adds managed deployment.
3. **"Explain the Managed Agents flow."** — Agent (versioned, once) → Session (per
   run, pointer only) → Environment → Container; event stream; config on the agent.
4. **"Tool Runner vs Agent SDK?"** — Both harness-only, you host; Runner loops over
   your tools (no built-ins), Agent SDK is Claude Code with built-in file/bash tools;
   different packages.
5. **"When Managed Agents over a self-hosted Tool Runner?"** — Want Anthropic to host
   loop + sandbox, versioned configs, long sessions, file/MCP mounts, scheduled runs;
   not on Bedrock/Vertex.

## Practice exercises
1. **(Recall)** Draw the harness/deployment grid and place all four approaches.
2. **(Mechanism)** Explain why the stream must be opened *before* the kickoff event.
3. **(Debugging)** Your Managed Agent session "hangs" forever on your side after a
   dropped connection. What did you forget, and how do you recover?
4. **(Design)** You need a nightly repo-scan agent. Argue for Managed Agents vs a
   self-hosted Tool Runner on a cron.
5. **(Trade-off)** Your task runs fine as a Tool Runner but you want zero ops. What do
   you gain and give up by moving to Managed Agents?
6. **(Judgment)** A teammate says "let's use the Claude Agent SDK to run our custom
   business tools in production." What's the mismatch, and what would you suggest?

## Mini-project — "Hello, Managed Agent"
Create an Agent (`agent_toolset_20260401`, a short system prompt), an Environment,
and one Session. Open the event stream *first*, send a `user.message` asking it to
create and read a file in `/workspace`, and print each event type as it arrives. Then
add one **custom tool** to the agent, and answer its `agent.custom_tool_use` event
with a `user.custom_tool_result`. Finally, break the loop correctly on a terminal
`stop_reason`. You now have the exact skeleton every Managed Agent uses.

---

### Quiz answers
1. Letting the **model** decide the control flow — plan, call a tool, read the
   result, choose the next step — in pursuit of a goal, looping until done.
2. **Managed Agents** — Anthropic runs the agent loop *and* hosts a per-session
   sandbox container; you supply only config and tool results.
3. On the **agent** (`agents.create()`). The session takes only a pointer to the
   agent by ID (+ optional version).
4. It accumulates orphaned agent objects, pays create latency on every run, and
   defeats the versioning model; create once, store the ID, reuse it.
5. Both are harness-only (you host); the **Tool Runner** loops over tools *you* define
   with no built-ins, while the **Agent SDK** is the full Claude Code harness with
   built-in file/bash/search tools.
6. When the idle carries `stop_reason.type == "requires_action"` — the session is
   waiting on *you* (a tool confirmation or custom tool result); break only on a
   terminal stop or `session.status_terminated`.

---

**Next:** Chapter 13 — *Projects, Artifacts, Memory, Security & Authentication*,
where we move from building agents to the surfaces and safeguards around them:
shared project context, rendered Artifacts, cross-session memory, and the security
and authentication practices that keep all of it from becoming a liability.
