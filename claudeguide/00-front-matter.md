# Mastering Claude
### The Definitive Practical Reference for Developers, AI Engineers, and Builders

---

## Preface

This book teaches Claude the way a senior engineer would mentor another engineer:
not just *what* a feature is, but *why* it exists, *when* to reach for it, *when
not to*, and what it costs you in tokens, latency, and complexity. Every capability
is presented with trade-offs, because in real systems there are no free lunches —
only decisions.

It is written to be read front-to-back by someone who already knows basic prompting
and wants to become a professional Claude user and AI engineer, and also to be used
as a reference you return to when you hit a specific problem.

### Who this is for
- Developers integrating Claude into real products.
- AI engineers building agents, RAG systems, and multi-agent workflows.
- Startup founders who want leverage from a small team.
- Researchers and technical leaders evaluating the platform.

### Accuracy, currency, and honesty
The Claude platform moves fast. This manuscript is written against the **latest
information available as of early 2026**. Two rules govern every page:

1. **Official Anthropic features** (models, the API, Claude Code, MCP, the Agent
   SDK, Managed Agents) are stated as fact and dated where time-sensitive.
2. **Community tools and skills** are only described in detail when they can be
   verified. Anything unverifiable is labeled `[UNVERIFIED]` and never invented.

Model IDs, pricing, and context windows change. Where this book gives a number, it
gives the date it was true. Always confirm current specifics against
`platform.claude.com/docs` or the `GET /v1/models` API before you depend on them.

---

## Table of Contents (high level)

- **Part I — Claude Fundamentals** (Ch 1–4)
- **Part II — Prompt Engineering** (Ch 5–8)
- **Part III — Claude Official Ecosystem** (Ch 9–13)
- **Part IV — Model Context Protocol (MCP)** (Ch 14–16)
- **Part V — Claude Community Skills** (Ch 17–18)
- **Part VI — Claude Workflows by Role** (Ch 19)
- **Part VII — AI Engineering** (Ch 20)
- **Part VIII — System Design with Claude** (Ch 21)
- **Part IX — Token Optimization** (Ch 22)
- **Part X — Enterprise Development** (Ch 23)
- **Part XI — Hidden Features** (Ch 24)
- **Part XII — Projects** (Ch 25–29)
- **Part XIII — Mastery** (Ch 30)

The detailed per-chapter tracker lives in [`README.md`](README.md).

---

## Glossary (growing — added to each chapter)

- **Token** — the atomic unit of text the model reads and writes; roughly ¾ of an
  English word on average, but varies heavily by language and code.
- **Context window** — the maximum number of tokens (input + output) a model can
  consider in a single request.
- **Adaptive thinking** — a mode where the model itself decides how much internal
  reasoning to spend before answering, replacing fixed "thinking budgets."
- **Effort** — a coarse dial (`low`→`max`) that trades thoroughness against token
  cost and latency.
- **Tool use / function calling** — the mechanism by which the model requests that
  your code run a function and return a result.
- **MCP (Model Context Protocol)** — an open protocol for connecting Claude to
  external tools, data, and prompts through a standard client/server interface.
- **Agent** — a system where the model decides, in a loop, which tools to call to
  accomplish an open-ended goal.
- **Prompt caching** — reusing the computation of a stable prompt prefix across
  requests to cut cost and latency.

## Acronym list (growing)
- **API** — Application Programming Interface
- **SDK** — Software Development Kit
- **MCP** — Model Context Protocol
- **RAG** — Retrieval-Augmented Generation
- **CoT / ToT** — Chain-of-Thought / Tree-of-Thought
- **TTFT** — Time To First Token
- **ITPM / OTPM** — Input / Output Tokens Per Minute (rate limits)
- **ZDR** — Zero Data Retention

## References (growing)
- Anthropic documentation: `https://platform.claude.com/docs`
- Model catalog & pricing: `https://platform.claude.com/docs/en/about-claude/models/overview`
- Model Context Protocol: `https://modelcontextprotocol.io`
- Claude Code documentation: `https://code.claude.com/docs`
