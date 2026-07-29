# Chapter 9 — Claude Code

> **Part III — Building on Claude · Chapter 9 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain what Claude Code *is* — Anthropic's official agentic coding tool — and how
   it differs from pasting code into a chat window or calling the API yourself.
2. Describe the core loop: how Claude Code reads files, runs commands, edits code,
   and plans multi-step work on your behalf.
3. Use the feature surface deliberately — slash commands, hooks, subagents, MCP
   servers, memory/`CLAUDE.md`, settings, and the permission model.
4. Decide **when to reach for Claude Code versus the raw API**, and why that's a
   different decision than "which model."
5. Understand the relationship between Claude Code and the **Claude Agent SDK** — the
   same harness, packaged as a library.

## Prerequisites
- Chapters 1–2 (the model family; adaptive thinking and the `effort` dial).
- Comfort at a terminal and with basic git.
- You've written or read code in at least one language.

## Estimated study time
- **Reading:** 55–70 minutes. **With projects/exercises:** ~2.5 hours.

## Practical projects
- **P9.1** — Initialize Claude Code in a real repo, write a `CLAUDE.md`, and have it
  make one small, reviewed change end to end.
- **P9.2** — Configure a permission allowlist and a `PostToolUse` hook that runs your
  formatter automatically after every edit.

## Exercises
Six, from recall to a workflow-design decision.

## Common mistakes this chapter inoculates against
- Treating Claude Code as "chat that can see my files" instead of an **agent that
  takes actions** — and skipping the safety implications.
- Auto-approving every action to "go faster," then discovering an unwanted `git push`.
- Never writing a `CLAUDE.md`, then re-explaining your project on every session.
- Confusing Claude Code (the tool) with the Claude Agent SDK (the library) with the
  Claude API (the endpoint) — three different things at three different layers.

---

## 9.1 What Claude Code actually is

Claude Code is **Anthropic's official agentic coding tool**: a program that puts
Claude in a loop with your codebase and your terminal. You describe a goal in natural
language; Claude reads the relevant files, proposes and runs commands, edits code,
checks its own work, and reports back. It ships primarily as a **command-line
interface (CLI)**, and is also available through desktop, web, and IDE surfaces — but
the CLI is the canonical form and the one this chapter centers on.

The distinction that matters most for an engineer is this:

> A chat window *talks about* your code. Claude Code *acts on* it — reading, running,
> and editing, in a loop, until the task is done or it needs you.

Everything downstream — the permission model, hooks, subagents — follows from that
one fact. Because Claude Code takes real actions (writing files, running shell
commands, making commits), it is fundamentally a different tool from a place you paste
snippets. It's closer to a junior engineer with terminal access than to an
autocomplete.

Claude Code is built on the same Messages API you'll meet in Chapter 10 (`POST
/v1/messages`), the same model family from Chapter 1, and the same adaptive
thinking/`effort` machinery from Chapter 2. What Claude Code *adds* on top of the raw
API is the **harness**: the agent loop, a set of built-in tools (read, write, edit,
bash, search, web), context management, permissions, and session state. You could
build a version of this yourself against the API — but you'd be reinventing months of
work.

> **Docs note.** Exact command names, flags, and config keys evolve. Treat this
> chapter as the durable mental model; confirm current syntax at **code.claude.com**.

---

## 9.2 How it works: the core loop

At heart Claude Code runs the agentic loop you'll see formalized in Chapters 11–12:

```mermaid
flowchart TD
    A[You state a goal] --> B[Claude plans / decides next step]
    B --> C{Needs an action?}
    C -- yes --> D[Proposes a tool call<br/>read / edit / bash / search]
    D --> E{Permission<br/>required?}
    E -- yes --> F[You approve or deny]
    E -- no --> G[Harness runs the tool]
    F -- approved --> G
    G --> H[Result returned to Claude]
    H --> B
    C -- no --> I[Final answer / done]
```

The built-in tools are what make it an agent rather than a chatbot:

| Tool (conceptually) | What Claude does with it |
|---|---|
| **Read / Glob / Grep** | Locate and read the files relevant to your request |
| **Edit / Write** | Make precise changes to code |
| **Bash** | Run tests, linters, builds, git, package managers |
| **Web search / fetch** | Pull in current docs or references when needed |

The loop is the important part. Claude doesn't answer in one shot — it reads a file,
learns something, runs a test, sees it fail, edits, re-runs. This is **plan → execute
→ reflect** from Chapter 2, made concrete against your repo. Front-loading a clear,
complete goal (Chapter 2, §2.4) produces dramatically better runs than drip-feeding
requirements, because the model can plan the whole arc up front.

---

## 9.3 The feature surface

Claude Code is configurable in ways that turn it from a generic assistant into
*your* assistant. The pieces below are the ones worth learning first.

### Memory — `CLAUDE.md`

A `CLAUDE.md` file at your project root is **durable, per-project instructions** that
Claude Code loads into context automatically every session: your architecture, build
commands, conventions, "don't touch these files," the way you like PRs written. It's
the single highest-leverage thing you can set up.

- **WHY:** without it you re-explain your project every session — wasted tokens and
  inconsistent behavior.
- **HOW:** create it by hand, or let Claude Code scaffold one (an `init`-style
  command). Keep it concise; it's part of the prompt on every turn.
- **TRADE-OFF:** everything in `CLAUDE.md` is context you pay for on every request.
  Put load-bearing facts there, not an essay.

### Slash commands

Reusable prompt shortcuts you invoke as `/name`. Some are built in (session control,
config); you can define your own as project files so a whole team shares them —
`/review`, `/ship`, `/write-tests`. A slash command is essentially a saved prompt
template, sometimes parameterized.

### Hooks

**Deterministic shell commands the harness runs at defined points** in the loop —
e.g. before a tool runs (`PreToolUse`), after (`PostToolUse`), when a session stops.
The critical mental distinction:

> Hooks are executed by the **harness**, not by Claude. They're the mechanism for
> "always do X" rules — because *you* guarantee them, not the model's good intentions.

Classic uses: run your formatter after every edit; block edits to protected paths;
run tests before a commit; log every command. If you want a guarantee, use a hook —
not a line in `CLAUDE.md` asking nicely.

### Subagents

Claude Code can spawn **subagents** — separate Claude instances with their own
context window and often a cheaper model or lower `effort` — to handle a scoped
sub-task (a broad code search, an independent workstream) and report back only the
conclusion. This is context engineering (Chapter 7) in action: the main agent's
context stays clean; the subagent's exploration doesn't pollute it. It's also the
**external-critique** pattern from Chapter 2 — a fresh-context reviewer catches what
the main line misses.

### MCP servers

The **Model Context Protocol (MCP)** lets Claude Code connect to external tools and
data sources — a database, an issue tracker, a documentation server, a browser —
through a standard interface. You configure MCP servers in settings; their tools then
appear to Claude alongside the built-ins. This is how Claude Code reaches beyond your
filesystem without Anthropic hard-coding every integration.

### Settings and the permission model

Configuration lives in JSON settings files, layered from user-global down to
project-local. The most consequential setting is **permissions** — covered next,
because it's the safety story.

---

## 9.4 Safety and the permission model

Because Claude Code takes real actions, it asks permission before consequential ones.
This is the feature that makes it safe to run against a real repo.

The model of it:

| Mode | Behavior | When to use |
|---|---|---|
| **Prompt (default)** | Claude asks before running tools that write or execute | Normal work — you stay in the loop |
| **Allowlist** | Named safe commands run without prompting; the rest still ask | Cut prompt fatigue on trusted, read-only ops |
| **Denylist** | Named dangerous commands are always blocked | Guardrails on destructive actions |
| **Autonomous / bypass** | Approvals skipped | Sandboxes/CI **only** — never on a machine you can't afford to let it mutate |

The professional's stance:

> **Start conservative. Add allowlist entries as you learn which commands are safe to
> auto-run.** The one-time cost of a permission prompt is trivial next to the cost of
> an unwanted `rm -rf`, `git push --force`, or migration against prod.

Read-only reads and searches are cheap to allow. Writes, shell commands with side
effects, network calls, and anything touching git history deserve a prompt until
you've explicitly decided otherwise. Hooks (§9.3) complement this: a `PreToolUse` hook
can *block* an action the permission system would otherwise allow, giving you
programmable guardrails beyond a static list.

---

## 9.5 When to use Claude Code vs. the API

This is a real decision, and it's **orthogonal to model choice** (Chapter 1). Both use
the same models; they differ in *who owns the loop*.

| Use **Claude Code** when… | Use the **raw API** (Chapter 10) when… |
|---|---|
| A human is doing interactive engineering work | You're building a product feature or automated pipeline |
| The task is "work in this repo" — read, edit, test, commit | You need programmatic control over each request/response |
| You want built-in file/bash/search tools for free | You want a specific, minimal set of your own tools |
| You value the harness (planning, context mgmt, permissions) | You want to own orchestration, logging, and error handling |
| One-off or exploratory: refactors, debugging, investigations | High-volume, repeatable, embedded in your app |

**A useful heuristic:** if the "user" is a *developer at a terminal*, reach for Claude
Code. If the "user" is *your application calling Claude on someone's behalf*, reach for
the API. Many teams use both — Claude Code to build the product, the API inside it.

---

## 9.6 The Agent SDK: Claude Code as a library

Here's the connection that ties Part III together. The **Claude Agent SDK**
(`claude-agent-sdk` for Python, `@anthropic-ai/claude-agent-sdk` for TypeScript) is
**Claude Code packaged as a library** — the same harness, built-in tools, agent loop,
context management, hooks, subagents, and permissions, exposed so you can embed it in
your own program.

> Claude Code is the harness you *run*. The Agent SDK is the same harness you
> *import*. You supply a prompt and options; it drives the loop on infrastructure you
> host.

Do not confuse the Agent SDK with two similarly-named things:

- It is **not** the plain Anthropic API SDK (`anthropic` / `@anthropic-ai/sdk`) —
  that's the raw Messages API from Chapter 10, no built-in tools, no loop.
- It is **not** the API's Tool Runner (`client.beta.messages.tool_runner`) — that loops
  over *tools you define* with no built-in file/bash tools or sandbox.

The Agent SDK is the "batteries-included coding/filesystem agent" tier: you want
Read/Write/Edit/Bash/Grep/WebSearch, subagents, and permissions, running on your own
infra. Its docs live at **code.claude.com/docs/en/agent-sdk**.

---

## 9.7 Worked example: a safe, hook-guarded workflow

Concretely, here's a realistic first setup for a repo.

**1. A minimal `CLAUDE.md`:**

```markdown
# Project: billing-service (TypeScript, pnpm)

## Commands
- Install: `pnpm install`
- Test: `pnpm test`
- Lint/format: `pnpm lint --fix`

## Conventions
- Never edit files under `src/generated/` — they're code-generated.
- All money values are integer cents. Never floats.
- After changing a route, add/update its test in `src/routes/__tests__/`.
```

**2. A settings snippet** — allow read-only git and the test runner without prompting,
keep everything else asking, and run the formatter automatically after each edit:

```jsonc
{
  "permissions": {
    "allow": ["Bash(git status)", "Bash(git diff:*)", "Bash(pnpm test:*)"]
  },
  "hooks": {
    "PostToolUse": [
      { "matcher": "Edit|Write", "command": "pnpm lint --fix" }
    ]
  }
}
```

Now a request like *"add a `GET /invoices/:id` route with a test, following our
conventions"* runs the full loop: Claude reads the existing routes, writes the handler
and the test, the `PostToolUse` hook formats the new files automatically, `pnpm test`
runs without a prompt, and Claude only stops to ask before anything it *isn't* pre-
authorized to do (like committing). You get autonomy where it's safe and a checkpoint
where it matters — exactly the balance §9.4 argued for.

> **Exact key names vary by version** — `matcher`/`command` shapes and permission
> string formats change; confirm at code.claude.com. The *structure* (allowlist +
> `PostToolUse` hook) is the durable pattern.

---

## Summary

- **Claude Code is Anthropic's official agentic coding tool** — it reads, runs,
  edits, and plans in a loop against your repo and terminal, not just talks about code.
- It's built on the **same Messages API and models** as everything else; what it adds
  is the **harness**: built-in tools, the agent loop, context management, and safety.
- The feature surface — **`CLAUDE.md` memory, slash commands, hooks, subagents, MCP
  servers, settings, permissions** — turns a generic assistant into a project-specific
  one. Hooks are run by the harness (guaranteed); `CLAUDE.md` lines are requests to the
  model (best-effort).
- The **permission model** is the safety story: start conservative, allowlist what's
  proven safe, reserve autonomous mode for sandboxes.
- **Claude Code vs. API** is a "who owns the loop" decision, not a model decision:
  developer-at-a-terminal → Claude Code; app-calling-Claude → API.
- The **Claude Agent SDK is Claude Code as a library** — the same harness you import,
  distinct from the plain API SDK and from the API Tool Runner.

## Key takeaways
1. It acts, it doesn't just answer — which is why permissions exist.
2. Put guarantees in **hooks**, project facts in **`CLAUDE.md`**, secrets nowhere near
   either.
3. Front-load a clear goal; the agent plans the whole arc better than it reacts to
   drips.
4. Three layers, don't conflate them: API (endpoint) → Agent SDK (harness as library)
   → Claude Code (harness you run).

## Cheat sheet

| You want… | Reach for… |
|---|---|
| Durable per-project instructions | **`CLAUDE.md`** at repo root |
| A guaranteed "always run X" rule | A **hook** (`PreToolUse`/`PostToolUse`) |
| A reusable saved prompt | A **slash command** |
| A scoped sub-task with clean context | A **subagent** |
| External tools/data (DB, tracker, browser) | An **MCP server** |
| To auto-run safe commands | Permission **allowlist** |
| Claude Code's power inside your own app | The **Claude Agent SDK** |
| Full manual control of each request | The **raw Messages API** (Chapter 10) |

## Quiz (answers below)
1. In one sentence, what makes Claude Code an *agent* rather than a chat interface?
2. Why is a **hook** a stronger guarantee than an instruction in `CLAUDE.md`?
3. You want Claude Code to auto-run `pnpm test` but still ask before `git push`. How?
4. What's the difference between the Claude Agent SDK and the plain Anthropic API SDK?
5. Give one task you'd do in Claude Code and one you'd build against the raw API.
6. Why should you *not* run in autonomous/bypass mode on your main workstation?

## Interview questions (what a strong answer covers)
1. **"What is Claude Code and how does it differ from the API?"** — Official agentic
   coding tool; harness (loop + built-in tools + permissions) over the same Messages
   API; developer-at-terminal vs. app-calling-Claude.
2. **"Walk me through Claude Code's safety model."** — Permission prompts by default;
   allowlist/denylist; autonomous only in sandboxes; hooks as programmable guardrails;
   start conservative.
3. **"When would you use hooks vs. `CLAUDE.md`?"** — Hooks = harness-executed
   guarantees (formatting, blocking, tests); `CLAUDE.md` = model-read context/
   conventions (best-effort).
4. **"How does the Agent SDK relate to Claude Code?"** — Same harness, packaged as a
   library; distinct from the API SDK (no loop/tools) and the Tool Runner (your tools,
   no sandbox).
5. **"What are subagents and why use them?"** — Fresh-context, often cheaper instances
   for scoped sub-tasks; keep main context clean; external-critique/parallelism.

## Practice exercises
1. **(Recall)** List four built-in tool categories Claude Code uses in its loop.
2. **(Reasoning)** Explain why "acts on code" implies a permission system while "talks
   about code" does not.
3. **(Design)** Write a `CLAUDE.md` skeleton for a project you know — commands,
   conventions, do-not-touch paths.
4. **(Config)** Sketch a permission allowlist + one `PostToolUse` hook for a Python
   repo using `ruff` and `pytest`.
5. **(Judgment)** A teammate proposes running Claude Code in bypass mode on the shared
   staging box to "save clicks." Give two risks and a safer alternative.
6. **(Decision)** For each: (a) refactoring a legacy module interactively, (b) a
   feature that summarizes user uploads in your SaaS — Claude Code or API? Justify.

## Mini-project — "Guard-railed repo assistant"
Take a real project and: (1) write a focused `CLAUDE.md`; (2) configure a permission
allowlist for your read-only and test commands; (3) add a `PostToolUse` hook that runs
your formatter after edits; (4) add a `PreToolUse` hook (or denylist entry) that blocks
edits to a generated/protected directory. Then give Claude Code a small, real task and
observe where it asks, where it runs freely, and where the hook fires. Note what you'd
tune. (This is the seed of the team-shared config you'll standardize in Part XII.)

---

### Quiz answers
1. It runs an action loop — reading, running commands, and editing files — rather than
   only producing text about code.
2. A hook is executed by the **harness deterministically**; a `CLAUDE.md` line is a
   request the model may or may not follow. For "always" rules you need the harness.
3. Add `pnpm test` (read/test commands) to the permission **allowlist**; leave `git
   push` off it so it still prompts (optionally denylist it).
4. The Agent SDK is Claude Code's **full harness** (loop, built-in file/bash tools,
   subagents, permissions) as a library; the API SDK is just a client for the raw
   Messages API — no loop, no built-in tools.
5. Claude Code: interactively refactor/debug a repo. API: an in-product feature that
   classifies or summarizes at scale. (Any developer-at-terminal vs. app-calling-Claude
   split.)
6. Autonomous mode skips approvals, so a mistaken destructive command (force-push,
   delete, prod migration) runs unchecked; reserve it for disposable sandboxes/CI.

---

**Next:** Chapter 10 — *The Claude API & SDKs*, where we drop below the harness to the
endpoint itself: the Messages API in depth, the official SDKs, authentication,
streaming, token counting, typed error handling, and a first end-to-end example in
Python and TypeScript.
