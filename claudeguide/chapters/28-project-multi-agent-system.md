# Chapter 28 — Project: Build a Multi-Agent System

> **Part XII — Chapter 28 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Build a working **orchestrator** that decomposes a goal and fans out to specialist
   sub-agents (research, plan, implement, verify).
2. Run sub-agents **in parallel** and **synthesize** their results into one answer.
3. Add **fresh-context adversarial verification** so a specialist's work is checked by
   an agent that doesn't share its assumptions.
4. Apply **cost controls** — per-agent model tiers, effort, and token budgets — so a
   multi-agent system doesn't 10× your bill for a task a single agent could do.
5. Decide, with evidence, **when multi-agent beats a single agent** and recognize its
   characteristic failure modes.

## Prerequisites

- Chapter 12 (agents and the tool-use loop) and Chapter 20 (multi-agent patterns and
  adversarial verification).
- Chapter 2 (plan/execute/reflect/critique) and Chapter 1 (model tiers, the three
  levers).
- A working Anthropic SDK setup (Python or TypeScript) and an API key.

## Estimated build time

- **Core build:** 3–4 hours. **With extensions and cost profiling:** ~6 hours.

## What you'll build

A command-line **research-and-build orchestrator** that takes a single high-level task
("add rate limiting to the payments API and document it"), splits it into subtasks,
dispatches them to specialist agents that run concurrently, has a skeptical verifier
attack the results, and synthesizes a final report — all under an explicit token
budget with a hard cap on total agent spawns.

## Exercises

Five exercises at the end, from a recall table to a design decision about topology.

## Common mistakes this chapter inoculates against

- Reaching for multi-agent when a single well-prompted agent would be cheaper and
  better.
- Letting sub-agents **share context**, so the "verifier" inherits the very blind
  spots it was meant to catch.
- Unbounded fan-out — an orchestrator that spawns agents that spawn agents until the
  bill (or the rate limit) explodes.
- Treating the orchestrator's synthesis as trustworthy just because it's confident.

---

## 28.1 When multi-agent actually wins

Before writing a line, be honest about whether you need this. A multi-agent system is
**more machinery, more tokens, and more failure surface** than a single agent. It pays
off in three specific situations:

1. **Parallelizable, separable subtasks.** The work splits into pieces that don't
   depend on each other's intermediate state (research three libraries; review a diff
   along three independent dimensions). Parallelism buys wall-clock time.
2. **Context isolation is a feature, not a cost.** You *want* the verifier to not see
   the implementer's reasoning, so it can't be anchored by it. Fresh context is the
   whole point (Chapter 2's external-critique move).
3. **Distinct roles need distinct configs.** A cheap `Haiku` scout, a `Sonnet`
   implementer, and an `Opus` verifier at high effort — different tiers per role,
   which a single agent can't express.

If none of these hold — the task is sequential, small, and single-skill — a single
agent with a good prompt will be **cheaper, faster, and easier to debug**. The
orchestrator overhead (extra planning turns, synthesis turns, inter-agent token
copying) is pure waste on a task that didn't need decomposition.

> **The decision in one line:** multi-agent earns its keep when subtasks are
> *independent*, when *context isolation* improves correctness, or when *different
> roles need different models* — otherwise prefer one agent.

---

## 28.2 The topology

```mermaid
flowchart TD
    U[User goal] --> O[Orchestrator<br/>Opus · plans + synthesizes]
    O -->|subtask 1| R[Research agent<br/>Haiku · low effort]
    O -->|subtask 2| P[Plan agent<br/>Sonnet · high]
    O -->|subtask 3| I[Implement agent<br/>Sonnet · xhigh]
    R --> B[(Shared result bus)]
    P --> B
    I --> B
    B --> V[Verifier<br/>Opus · fresh context<br/>adversarial]
    V -->|findings| O
    O --> F[Synthesized answer + report]
    V -. re-run if critical .-> I
```

Four things to notice in this topology:

- The **orchestrator plans and synthesizes** but does not do the specialist work
  itself — it's a coordinator.
- Specialists write to a **result bus** (just a dict/list in memory here) rather than
  talking to each other directly. Star topology, not mesh: it keeps token flow and
  failure modes tractable.
- The **verifier gets a fresh context** — it sees the *outputs*, not the specialists'
  reasoning traces. That's what makes its critique adversarial rather than a rubber
  stamp.
- There is exactly **one level of fan-out**. Sub-agents do not spawn sub-agents. This
  single rule prevents the most common cost blowup.

---

## 28.3 Setup

```bash
mkdir multi-agent && cd multi-agent
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install anthropic
export ANTHROPIC_API_KEY=sk-ant-...
```

We'll build with the raw Messages API so the mechanics are visible; in production
you'd likely use the Tool Runner or Agent SDK (Chapter 12) to avoid hand-rolling the
loop. The concepts transfer directly.

---

## 28.4 A specialist agent, minimally

Every specialist is the same shape: a role prompt, a model tier, an effort level, and
a token budget. We wrap one agentic turn (no tools here for brevity; add them per
Chapter 11).

```python
import os, anthropic

client = anthropic.Anthropic()

def run_agent(role_system: str, task: str, *,
              model: str, effort: str, max_tokens: int) -> dict:
    """Run one specialist. Returns text + token usage."""
    resp = client.messages.create(
        model=model,
        max_tokens=max_tokens,
        system=role_system,                       # role/constraints first (cacheable)
        messages=[{"role": "user", "content": task}],
        # Adaptive thinking + effort is the modern control (Ch.2/11).
        # Shown conceptually; confirm exact field names for your SDK version.
        extra_body={"thinking": {"type": "adaptive"},
                    "output_config": {"effort": effort}},
    )
    text = "".join(b.text for b in resp.content if b.type == "text")
    return {"text": text,
            "in_tokens": resp.usage.input_tokens,
            "out_tokens": resp.usage.output_tokens}
```

Note the deliberate parameters: **`model`, `effort`, and `max_tokens` are per-agent**,
not global. That's the whole reason to build this instead of one giant prompt — each
role gets the cheapest configuration that does its job.

---

## 28.5 The orchestrator: plan → fan out → verify → synthesize

### Step 1 — Plan (decompose the goal)

```python
import json

PLANNER = """You are an orchestrator. Decompose the user's goal into 2-4 INDEPENDENT
subtasks that can run in parallel. Return ONLY JSON:
{"subtasks":[{"role":"research|plan|implement","task":"..."}]}
Prefer fewer subtasks. If the goal is simple, return a single subtask."""

def plan(goal: str) -> list[dict]:
    out = run_agent(PLANNER, goal, model="claude-opus-4-8",
                    effort="high", max_tokens=1500)
    return json.loads(out["text"])["subtasks"]
```

The planner is told to **prefer fewer subtasks** and to return a single one for simple
goals. This is a cost guardrail baked into the prompt: the system degrades gracefully
to a single agent when decomposition wouldn't help.

### Step 2 — Fan out in parallel

Sub-agents are independent, so run them concurrently with a thread pool. Each call is
network-bound, so threads (not async) are plenty.

```python
from concurrent.futures import ThreadPoolExecutor

ROLE_CONFIG = {
    "research":  ("claude-haiku-4-5",  "low"),
    "plan":      ("claude-sonnet-5",   "high"),
    "implement": ("claude-sonnet-5",   "xhigh"),
}
ROLE_SYSTEM = {
    "research":  "You are a research specialist. Gather facts concisely. Cite sources.",
    "plan":      "You are a planning specialist. Produce a concrete, ordered plan.",
    "implement": "You are an implementation specialist. Write correct, minimal code.",
}

def fan_out(subtasks: list[dict], budget) -> list[dict]:
    def one(st):
        model, effort = ROLE_CONFIG[st["role"]]
        budget.charge_or_raise()                  # cost control, see §28.7
        r = run_agent(ROLE_SYSTEM[st["role"]], st["task"],
                      model=model, effort=effort, max_tokens=4000)
        return {"role": st["role"], "task": st["task"], **r}
    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(one, subtasks))
```

### Step 3 — Adversarial verification (fresh context)

This is the step that separates a serious multi-agent system from a demo. The verifier
receives **only the outputs**, framed as work to attack — not the specialists'
reasoning.

```python
VERIFIER = """You are a skeptical, adversarial reviewer with FRESH context. You did
NOT produce this work. Assume it contains at least one real problem. For each result,
find: incorrect claims, unstated assumptions, missing edge cases, security issues.
Return ONLY JSON: {"findings":[{"severity":"critical|major|minor","where":"...",
"issue":"...","fix":"..."}], "verdict":"pass|revise"}"""

def verify(results: list[dict]) -> dict:
    packet = "\n\n".join(f"### {r['role']}\n{r['text']}" for r in results)
    out = run_agent(VERIFIER, packet, model="claude-opus-4-8",
                    effort="high", max_tokens=2000)
    return json.loads(out["text"])
```

Two design choices matter here. First, the verifier runs on a **stronger tier
(`Opus`)** than some of the workers — you spend where correctness is decided. Second,
the prompt says *"assume it contains at least one real problem."* Fresh-context
adversarial framing consistently catches errors that self-reflection (the same agent
reviewing itself) misses, because it doesn't inherit the original's blind spots
(Chapter 2, §2.4).

### Step 4 — Synthesize

```python
SYNTH = """You are the orchestrator. Combine the specialist results into one coherent
answer. Apply the verifier's findings: fix or flag every 'critical' finding. Be
explicit about anything left uncertain."""

def synthesize(goal, results, findings) -> str:
    bus = "\n\n".join(f"### {r['role']}\n{r['text']}" for r in results)
    packet = f"GOAL:\n{goal}\n\nRESULTS:\n{bus}\n\nFINDINGS:\n{json.dumps(findings)}"
    return run_agent(SYNTH, packet, model="claude-opus-4-8",
                     effort="high", max_tokens=4000)["text"]
```

### Wiring it together

```python
def orchestrate(goal: str) -> str:
    budget = Budget(max_agents=8, max_tokens=300_000)
    subtasks = plan(goal)
    results  = fan_out(subtasks, budget)
    findings = verify(results)
    if findings["verdict"] == "revise":
        # Optional single re-run of implement agents on critical findings.
        results = fan_out([s for s in subtasks if s["role"] == "implement"], budget)
        findings = verify(results)
    return synthesize(goal, results, findings)
```

Note the **bounded** re-run: the verifier can trigger *one* revision cycle, not an
unbounded loop. A verify→revise loop with no cap is a classic way to burn tokens
chasing a "pass" verdict the system can't reach.

---

## 28.6 Testing it

Run a real task and inspect each stage's output before trusting the whole:

```python
if __name__ == "__main__":
    print(orchestrate(
        "Compare Redis vs. in-process token-bucket rate limiting for a Python API, "
        "recommend one, and sketch the implementation."))
```

Test in layers, cheapest first:

- **Plan sanity:** print `subtasks`. Are they genuinely independent? If subtask 3
  needs subtask 2's output, your decomposition is wrong — fix the planner prompt, not
  the executor.
- **Verifier bite:** deliberately inject a bug into a specialist's output and confirm
  the verifier flags it as `critical`. A verifier that always says `pass` is worse
  than none — it manufactures false confidence.
- **Degenerate case:** give it a trivially simple goal and confirm the planner returns
  a single subtask (no needless fan-out).

---

## 28.7 Cost controls (the part teams skip and regret)

Multi-agent systems fail *financially* far more often than they fail functionally. A
minimal budget guard:

```python
class BudgetExceeded(Exception): ...

class Budget:
    def __init__(self, max_agents: int, max_tokens: int):
        self.max_agents, self.max_tokens = max_agents, max_tokens
        self.agents = 0
    def charge_or_raise(self):
        self.agents += 1
        if self.agents > self.max_agents:
            raise BudgetExceeded(f"agent cap {self.max_agents} hit")
```

Four controls, in order of impact:

| Control | Why it matters |
|---|---|
| **Hard agent-spawn cap** | Bounds the worst case regardless of what the planner decides. The single most important guardrail. |
| **Per-role model tier** | Haiku scouts, Sonnet workers, Opus only for planning/verification. Most of the bill is decided here. |
| **Per-role effort** | `low` for research/scouts, `xhigh` only for the implement step that needs it. |
| **One level of fan-out; bounded re-runs** | Prevents recursive spawning and infinite verify→revise loops. |

A useful mental cost model: a single-agent solution costs roughly *one* agentic
conversation. This system costs *plan + N specialists + verify + synthesize* — often
**4–7× the tokens**. That multiplier is only worth it when parallelism, isolation, or
per-role tiers buy you something a single agent can't. Measure the real ratio on your
task (sum `in_tokens`/`out_tokens` across calls) and compare against a single-agent
baseline before shipping.

---

## 28.8 Failure modes

| Failure mode | Symptom | Mitigation |
|---|---|---|
| **Over-decomposition** | 4 agents for a 1-agent task; cost balloons | Planner prompt: "prefer fewer; single subtask if simple" |
| **Context leakage** | Verifier rubber-stamps everything | Give verifier outputs only, adversarial framing, stronger tier |
| **Coordination cost > benefit** | Slower and pricier than one agent | Reserve multi-agent for independent subtasks |
| **Synthesis hallucination** | Final answer asserts things no specialist said | Make synthesizer cite which result each claim comes from |
| **Runaway fan-out** | Rate-limit errors, surprise bill | Hard agent cap; one fan-out level; bounded re-runs |
| **Silent specialist failure** | One agent errored; answer built on a gap | Check each result's `stop_reason`; treat empty results as failures |

---

## 28.9 Trade-offs and extensions

**Trade-offs.** Star topology (used here) is easy to reason about but the orchestrator
is a bottleneck and single point of failure. A mesh (agents talking directly) can be
faster but multiplies token copying and failure surface — rarely worth it. Parallelism
cuts wall-clock time but not token cost; if you're cost-bound, not latency-bound,
parallelism alone doesn't help.

**Extensions to try:**

- Give specialists **real tools** (file read, web search, code execution) via the
  Chapter 11 tool loop, turning this into a genuine autonomous builder.
- Add a **router** in front of the planner that decides *single-agent vs. multi-agent*
  from the goal — the ultimate cost control.
- Stream the orchestrator's progress so a user sees each specialist finish rather than
  waiting for the whole pipeline.
- Persist the result bus so a failed run can **resume** from the last completed stage.

---

## Summary

- Multi-agent wins on **independent subtasks**, **context isolation for correctness**,
  or **per-role model tiers** — otherwise a single agent is cheaper and simpler.
- The **star topology** — orchestrator plans and synthesizes; specialists write to a
  result bus; one fan-out level — keeps cost and failure surface tractable.
- **Fresh-context adversarial verification** is the load-bearing idea: the verifier
  sees outputs, not reasoning, and is told to assume a problem exists.
- **Cost controls are architecture, not an afterthought:** hard agent cap, per-role
  tier and effort, one fan-out level, bounded re-runs. Expect a 4–7× token multiplier
  and justify it with measurement.

## Key takeaways

1. Prefer one agent until independence, isolation, or per-role tiers demand more.
2. Isolate the verifier's context or its critique is theater.
3. Bound everything: spawns, fan-out depth, revision loops.
4. Always benchmark the multi-agent cost against a single-agent baseline.

## Cheat sheet

| You want… | Do this |
|---|---|
| Faster wall-clock on separable work | Parallel fan-out (ThreadPoolExecutor) |
| Catch errors self-review misses | Fresh-context adversarial verifier, stronger tier |
| Keep the bill sane | Per-role tier/effort; hard agent cap; one fan-out level |
| Graceful degradation | Planner returns single subtask for simple goals |
| Avoid infinite loops | Cap the verify→revise cycle at one |
| Trustworthy final answer | Synthesizer cites which result each claim came from |

## Quiz (answers below)

1. Name the three situations where multi-agent beats a single agent.
2. Why must the verifier receive outputs but not the specialists' reasoning?
3. What does a hard agent-spawn cap protect you from that per-role tiers don't?
4. Your planner returns 4 subtasks for a trivial goal. What's the fix, and where?
5. Parallel fan-out cuts latency. Does it cut token cost? Explain.
6. Why cap the verify→revise loop at one cycle?

## Interview questions (what a strong answer covers)

1. **"When would you *not* use a multi-agent system?"** — Sequential, small,
   single-skill tasks; coordination overhead and token multiplier outweigh benefits;
   prefer one well-prompted agent.
2. **"How do you keep a verifier from rubber-stamping?"** — Fresh context, outputs
   only, adversarial framing ("assume a problem exists"), stronger/independent tier.
3. **"How do you stop a multi-agent system's cost from exploding?"** — Hard spawn cap,
   per-role tiers/effort, one fan-out level, bounded re-runs, benchmark vs. single-agent.
4. **"Star vs. mesh topology — trade-offs?"** — Star is simple and debuggable but has a
   bottleneck; mesh is faster but multiplies token copying and failure surface.
5. **"Where does synthesis go wrong?"** — Hallucinating claims no specialist made; fix
   with citation-to-source and applying verifier findings.

## Extension exercises

1. **(Recall)** Draw the star topology and label each node's model tier and effort.
2. **(Build)** Add a front-door router that chooses single- vs. multi-agent from the
   goal; measure how often it saves a fan-out.
3. **(Adversarial)** Inject three subtle bugs into specialist outputs; tune the
   verifier prompt until it catches all three without false positives on clean output.
4. **(Cost)** Instrument total tokens; run the same 5 tasks single-agent and
   multi-agent; report the real multiplier and which tasks justified it.
5. **(Design)** Redesign the topology for a task where subtask 3 genuinely depends on
   subtask 2. Is it still multi-agent, or a sequential pipeline? Defend your choice.

---

### Quiz answers

1. Independent/parallelizable subtasks; context isolation improving correctness;
   distinct roles needing distinct model tiers.
2. So its critique is genuinely external — sharing reasoning would anchor it to the
   original's blind spots, reproducing self-reflection's ceiling.
3. It bounds the worst case regardless of the planner's decisions or recursive
   spawning; tiers only reduce per-agent cost, not the count.
4. Strengthen the **planner prompt** to prefer fewer subtasks and return a single one
   for simple goals — the guardrail belongs at decomposition.
5. No. Parallelism reduces wall-clock latency but the same tokens are still billed;
   only fewer/cheaper agents reduce cost.
6. To prevent an unbounded loop chasing a "pass" verdict the system may never reach,
   which burns tokens without converging.

---

**Next:** Chapter 29 — *Project: Code Review Pipeline & Automated Documentation*, where
we turn the adversarial-verification idea into a production pipeline that reviews a
diff across correctness, security, and performance — then filters findings before
reporting — and separately auto-generates docs from code.
