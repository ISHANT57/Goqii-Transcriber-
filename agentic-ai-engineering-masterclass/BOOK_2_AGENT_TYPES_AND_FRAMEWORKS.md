# Agentic AI Engineering Masterclass
## Book 2 — Agent Types & Frameworks: Multi-Agent Systems, Browser Agents, Code Agents

**Cross-references, kept brief on purpose:** MCP is covered in full in
`genai-engineering-masterclass` Book 2 Part IV — not repeated here beyond how it fits a
multi-agent architecture. Tool use mechanics (schema, validation) are in that same book's
Part III and `AI_SYSTEMS_DEEPDIVE.md` §6.3.

---

## Production Story
A single agent is asked to "research this topic and write a report." It does both tasks in
one long, unstructured trajectory — research steps and writing steps interleaved, with no
clean separation, making the trajectory hard to debug and the research quality hard to
evaluate independently of the writing quality. **Splitting this into a research agent (whose
only job is gathering and verifying facts) and a writing agent (whose only job is producing
prose from verified facts)** — coordinated by a third, orchestrating layer — makes each
piece individually testable, and lets you swap or improve one without touching the other. This
is the actual argument for multi-agent systems, restated concretely.

---

# Part I — Multi-Agent Systems

## Why split one agent into many
The same Single Responsibility argument from `OOD_LLD_MASTERY.md`'s SOLID section, applied at
the agent level instead of the class level: a single monolithic agent handling research,
writing, and fact-checking has three genuinely different jobs conflated into one trajectory —
harder to evaluate (which part failed?), harder to improve (a prompt tweak for writing quality
might degrade research behavior), harder to debug (Book 3).

## Orchestrator-worker — the dominant real pattern
```
Orchestrator agent
  ├── decomposes the task
  ├── delegates sub-tasks to specialized worker agents
  ├── collects and integrates their results
  └── decides when the overall task is complete
Worker agents (research, writing, code, ...)
  └── each scoped to ONE job, with only the tools that job needs
```
**Directly the same architecture as this repo's own two-call note-generation flow**
(`RESUME_DEFENSE_PACK.md` claim 3) at a larger scale — one step's output feeds the next, each
step has a narrower, more verifiable responsibility than one monolithic call would. Multi-agent
orchestration is this same decomposition instinct, generalized to genuinely autonomous,
multi-step workers instead of two fixed LLM calls.

## Communication patterns between agents
- **Sequential handoff** — worker A's complete output becomes worker B's input (the
  orchestrator-worker pattern above, in its simplest form)
- **Shared scratchpad/blackboard** — agents read and write to a common state store, allowing
  more flexible, less strictly-ordered collaboration — more powerful, genuinely harder to
  reason about and debug (Book 3), since any agent can be influenced by any other agent's
  writes at any time
- **Debate/critique** — two or more agents argue different positions or critique each other's
  output before a final synthesis — directly the same adversarial-verification pattern used
  elsewhere in this whole prep set (independent skeptics trying to refute a claim) — genuinely
  effective at catching errors a single agent's self-reflection (Book 1, Part III) would miss,
  since a *different* agent's blind spots rarely overlap with the original's.

## The privilege-separation connection — restated for multi-agent specifically
`genai-engineering-masterclass` Book 3's AI-security discussion (privilege separation, minimum
tool access per agent) applies with extra force here: a worker agent reading untrusted content
should genuinely **not** hold the same broad tool access as the orchestrator — multi-agent
architecture is itself a natural enforcement point for that principle, since each worker's
tool scope is a real, structural boundary, not just a prompt-level instruction.

## Common mistakes
- **Splitting into multiple agents for a task that's genuinely sequential and simple** —
  overhead (more LLM calls, more coordination complexity) with no real benefit over a single
  well-structured agent or even a plain pipeline (`AI_SYSTEMS_DEEPDIVE.md`'s "when an agent is
  the wrong tool" applies doubly to multi-agent systems).
- **A shared blackboard with no access control** — every agent able to read/write everything
  reproduces the privilege-separation failure mode at agent-communication scale, not just
  tool-access scale.
- **No clear termination condition for the orchestrator** — "when is the overall task
  actually done" needs to be as explicit at the orchestrator level as step-termination is at
  the single-agent level (`AI_SYSTEMS_DEEPDIVE.md` §6.3).

## Mental model
**A single agent is one person trying to research, write, and fact-check alone, in their own
head, with no one to catch their blind spots. A multi-agent system is a small team — more
coordination overhead, but each member does one job well, and their blind spots don't overlap.**

## Cheat sheet
```
Orchestrator-worker → the dominant real pattern, same decomposition instinct as a pipeline
Sequential handoff → simplest, most debuggable. Shared blackboard → flexible, harder to reason about.
Debate/critique → adversarial verification between agents, catches errors self-reflection misses
Scope each worker's tools to its OWN job — privilege separation applies per-agent, not just per-call
```

## Exercise
Design a multi-agent architecture for "research this topic and write a report" (the Production
Story) — name each agent, its scoped tool access, and exactly what the orchestrator uses to
decide the overall task is complete.

---

# Part II — Browser Automation Agents

## Two genuinely different approaches
- **No-code/visual workflow tools** (Automa, and similar) — a fixed sequence of pre-defined
  steps (navigate, click, extract), configured by a human, executed deterministically every
  run. **This session's own earlier work is a real, direct example** — the Google-to-
  StackOverflow Automa workflow built and debugged earlier in this conversation is exactly
  this category: a deterministic block chain, not an LLM reasoning about what to click next.
- **LLM-driven browser agents** — a model observes the current page (via a DOM snapshot,
  accessibility tree, or screenshot), reasons about what action achieves the goal, and takes
  it, adapting to a page that doesn't match a pre-scripted flow — genuinely agentic, using the
  same ReAct-style loop from Book 1, with "click element X" as one of the available tools.

## Why the distinction matters practically
A deterministic workflow (Automa) is fast, cheap, and perfectly reliable **as long as the
target page's structure doesn't change** — exactly the fragility this session's own
troubleshooting surfaced: Google's dynamic/obfuscated class names breaking a hardcoded
selector is a real, direct illustration of a deterministic workflow's actual failure mode. An
LLM-driven agent trades some speed and cost for genuine adaptability to a changed page —
worth its cost specifically when the target surface is unpredictable or frequently changing,
not worth it for a stable, well-known flow a deterministic tool handles perfectly well and far
more cheaply.

## Accessibility tree vs. screenshot-based grounding
An LLM-driven browser agent needs to "see" the page to decide what to click. **Accessibility
tree/DOM-based grounding** (structured element data — tag, role, label, position) is cheaper
and more precise than **screenshot-based grounding** (the model interprets a rendered image) —
but a page with poor semantic HTML (`frontend-engineering-masterclass` Book 1's whole
argument for semantic elements) gives a DOM-based agent far less useful structure to reason
over, which is a genuinely interesting, concrete reason semantic HTML matters even for
non-human "users" of a page.

## Common mistakes
- **Reaching for an LLM-driven agent when a deterministic workflow (Automa-style) would work
  just as well, more cheaply and more reliably** — exactly the "don't use an agent when a
  pipeline suffices" principle, applied to browser automation specifically.
- **Hardcoding brittle selectors in a deterministic workflow against a page with unstable,
  dynamic class names** — this session's own real Automa debugging session, restated as the
  general lesson: prefer the element picker (live re-selection) or a stable identifying
  attribute over a hand-copied, likely-to-change selector.

## Mental model
**A deterministic browser workflow is a memorized route through a building you've walked
before — fast, but it breaks the moment a door moves. An LLM-driven browser agent is someone
who's never been in the building, reading the signs as they go — slower, more expensive, but
it still finds the room if the layout changed.**

## Cheat sheet
```
Deterministic workflow (Automa-style) → fast, cheap, breaks on structural page changes
LLM-driven browser agent → adapts to change, slower/costlier, genuinely agentic (ReAct loop)
DOM/accessibility-tree grounding → cheaper, more precise than screenshot-based grounding
Semantic HTML → matters even for agentic "users," not just human accessibility
```

## Exercise
Revisit this session's own Automa workflow (Google → click → StackOverflow). Explain, using
this book's framework, exactly why an LLM-driven browser agent would have been more robust
against Google's dynamic class names than the hardcoded-selector approach — and why it still
might not have been the *right* choice given the cost tradeoff for such a simple, one-off task.

---

# Part III — Code Agents

## This is the most directly-grounded section in this entire series
**The tool generating this document is itself a code agent** — reading files, editing them,
running shell commands, verifying its own changes, all via the tool-calling loop from Book 1.
This section describes real, current behavior, not a hypothetical.

## What makes a code agent specifically hard, beyond general agent challenges
- **Verifiability is unusually strong** — unlike many agent tasks, code has an actual, checkable
  ground truth: does it compile, do the tests pass, does the change do what was asked. This is
  a genuine advantage over harder-to-verify tasks (open-ended writing, research synthesis) —
  and it's *why* code agents can self-correct effectively (Book 1's reflection loop) by
  literally running the code and observing whether it's actually correct, not just plausible.
- **The blast radius of a wrong action is real** — a browser agent clicking the wrong element
  is usually recoverable; a code agent running `rm -rf` on the wrong path, or force-pushing
  over someone's work, is not. This is exactly why session-level safety instructions (checking
  `git status` before destructive operations, staging changes for review rather than
  auto-committing) matter more for code agents than almost any other agent type.
- **Context management across a large codebase** is a genuinely hard, unsolved-in-general
  problem — a codebase far exceeds any context window, so a code agent needs real strategies
  (search/grep before reading, targeted reads instead of reading everything) rather than
  brute-force "read the whole repo" — directly the same context-management discipline from
  Book 1, Part II, applied to source code specifically. **This entire documentation set's own
  "orient before you read deeply" method** (`codebase-reverse-engineering-series` Book 1) is,
  concretely, a code agent's own practical context-management strategy, generalized into
  advice for humans.

## The self-verification loop, concretely
```
edit code → run tests/typecheck/build → observe pass/fail → if fail: diagnose from the
actual error message → make a targeted fix → re-verify
```
This is Book 1's reflection loop, made unusually crisp by code's verifiability — "did this
work" has an actual, machine-checkable answer, not just a self-assessed one.

## Common mistakes
- **A code agent with no verification step** — editing code and declaring success without
  ever running a test/build/typecheck to confirm — exactly the "technically executed, didn't
  achieve the goal" failure mode from Book 1's reflection discussion, at its most consequential.
- **No safety rails on destructive operations** — a code agent should treat `git reset --hard`,
  force-push, and bulk deletion with the same human-in-the-loop caution
  (`genai-engineering-masterclass` Book 3 Part IV) any high-stakes agent action deserves.
- **Reading an entire large codebase into context "to be thorough"** instead of targeted
  search-then-read — expensive, and dilutes attention across mostly-irrelevant content per
  the lost-in-the-middle effect (`genai-engineering-masterclass` Book 1).

## Mental model
**A code agent has the best possible feedback signal any agent type gets — the code either
runs correctly or it doesn't — which is exactly why "always verify, never just declare
success" is the single highest-leverage discipline for this specific agent type.**

## Cheat sheet
```
Code has real, checkable ground truth (tests/build/typecheck) → the strongest verification signal any agent gets
Blast radius of a wrong action is real → destructive ops need explicit safety rails, not just good intentions
Search/grep before reading → the practical context-management strategy for a codebase too large for one context window
Self-verification loop: edit → run checks → observe real pass/fail → targeted fix → re-verify
```

## Exercise
Design the verification step for a code agent asked to "add input validation to this
endpoint" — what would it actually need to run/check to confirm the change is correct, not
just that it compiles?

---

# Part IV — Agent Frameworks: A Comparison

> `genai-engineering-masterclass` Book 2 Part V already covers the SDK/orchestration-framework
> tradeoff generally (raw SDK vs. LangChain-style orchestration). Here: frameworks
> specifically built around the agent loop and multi-agent orchestration.

| Framework | Core model | Best fit |
|---|---|---|
| **LangGraph** | Agent behavior as an explicit state graph — nodes are steps, edges define transitions, including conditional branches | Complex, non-linear agent logic needing explicit, inspectable control flow |
| **CrewAI** | Role-based multi-agent teams — agents defined with a role/goal/backstory, coordinated toward a shared objective | Multi-agent tasks that map naturally onto human-team-like roles (researcher, writer, reviewer) |
| **AutoGen** | Conversational multi-agent framework — agents "talk" to each other in a structured conversation to reach a solution | Tasks well-suited to a debate/critique communication pattern (Part I) |

**The real, generalizable lesson, not a vendor recommendation:** every framework here is
solving the *same* underlying problems this whole series covers — planning, memory, tool use,
multi-agent coordination — with a different default *shape* imposed on how you express them.
Choosing between them is the same minimalist-vs-opinionated tradeoff from
`backend-engineering-masterclass` (Express vs. NestJS, restated for agents): a raw
tool-calling loop hand-built on a provider SDK is minimalist and fully flexible; a framework
like LangGraph is opinionated and enforces structure, earning its cost once the agent logic
genuinely outgrows what's comfortable to hand-roll.

## Common mistakes
- **Adopting a heavy agent framework for a simple, single-agent, few-tool use case** — the
  same "no unrequested abstraction" instinct from `OOD_LLD_MASTERY.md`, at the framework-choice
  layer.
- **Choosing a framework by popularity rather than by which core model (graph, role-based
  team, conversational) actually matches the task's natural shape.**

## Exercise
For the multi-agent research/writing system designed in Part I's exercise, argue which of the
three frameworks in this table would fit its actual shape best, and why the other two would
fit less naturally.

---

# Series Roadmap
- Book 1 — Agent Architecture Fundamentals
- **Book 2 (this book)** — Agent Types & Frameworks
- **Book 3** — Production Agentic Systems
