# Agentic AI Engineering Masterclass

**Heavy overlap warning, more than any previous volume.** `interview-material/AI_SYSTEMS_
DEEPDIVE.md` §6.3 already covers the core agent loop, termination conditions, and when NOT to
use an agent — grounded in CampusAgent. `genai-engineering-masterclass` Book 2 Part IV already
covers MCP in depth; Book 3 Part IV already covers human-in-the-loop for high-stakes agent
actions. **This series does not repeat any of that** — it points to the exact section each
time and spends its own pages on what's genuinely new: planning strategies, memory
architecture, multi-agent orchestration, browser/code agent specifics, and debugging a live
agent trace.

**Grounding, honestly stated:** this repo has LLM function-calling (a real, two-call
architecture — `RESUME_DEFENSE_PACK.md` claim 3) but no autonomous agent loop of its own.
CampusAgent, referenced throughout, is a separate repo — its specifics are ⚠ unverified,
same caveat as `RESUME_DEFENSE_PACK_2.md`. Two sections are grounded in something more
direct than any repo: **Code Agents** draws on this session's own live behavior (the tool
you're reading this through), and **Browser Automation** connects back to the real Automa
workflow debugged earlier in this exact conversation.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Agent Architecture Fundamentals](BOOK_1_AGENT_ARCHITECTURE_FUNDAMENTALS.md) | ReAct vs plan-and-execute vs tree-of-thought, episodic/semantic memory, reflection as a computational step | ~219 lines |
| [Book 2 — Agent Types & Frameworks](BOOK_2_AGENT_TYPES_AND_FRAMEWORKS.md) | Multi-agent orchestration, browser agents (ties back to this session's real Automa work), code agents (grounded in the tool writing this document), LangGraph/CrewAI/AutoGen | ~267 lines |
| [Book 3 — Production Agentic Systems](BOOK_3_PRODUCTION_AGENTIC_SYSTEMS.md) | Workflow engines (extending this repo's own job queue), multi-agent evaluation, agent-specific deployment, debugging a live non-deterministic trace | ~239 lines |

**Series complete.**
