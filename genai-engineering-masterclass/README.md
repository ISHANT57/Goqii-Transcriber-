# Generative AI Engineering Masterclass

**Cross-references, not duplication:** `interview-material/AI_SYSTEMS_DEEPDIVE.md` already
covers this repo's real RAG internals (chunking, HNSW vs IVF, RRF), evaluation methodology
(precision/recall@k, the honest 9-task-sample critique), agent design, and production LLM
concerns (cost, latency, fallback chains) — grounded in CampusBrain, CampusAgent, and GitaBot.
This series points to that file rather than repeating it, and goes deep on what's genuinely
uncovered: how transformers actually work, tokenization, prompt engineering technique,
fine-tuning, MCP, and a real security deep-dive on prompt injection.

**Grounding varies by topic.** This repo's Gemini function-calling implementation
(`packages/shared/src/llm/tools.ts`, `LLMProvider.ts`) is real, quoted, and genuinely
excellent — a provider-neutral tool schema with hallucination-resistant instructions baked
directly into field descriptions. Transformer internals, tokenization mechanics, fine-tuning,
and MCP are 🌐 general pattern — this repo doesn't fine-tune a model or run an MCP server, so
those sections teach the concept honestly, not a claim about this specific codebase.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — LLM Fundamentals](BOOK_1_LLM_FUNDAMENTALS.md) | Self-attention, decoder-only architecture, tokenization economics, "lost in the middle" context effects | ~217 lines |
| [Book 2 — Building With LLMs](BOOK_2_BUILDING_WITH_LLMS.md) | Prompt engineering taught through this repo's real hallucination-resistant tool schema, fine-tuning decision framework, real tool-calling architecture, MCP, AI SDKs | ~358 lines |
| [Book 3 — Production AI Systems](BOOK_3_PRODUCTION_AI_SYSTEMS.md) | RAG/evaluation as decision frameworks, guardrails, and a real depth chapter on prompt injection (direct/indirect, privilege separation, human-in-the-loop) | ~293 lines |

**Series complete.**
