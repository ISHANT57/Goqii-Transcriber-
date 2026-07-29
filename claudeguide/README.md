# Mastering Claude — The Definitive Practical Reference

> A comprehensive, hands-on book for developers, AI engineers, founders, and
> researchers who want to master Claude end-to-end: the models, prompt
> engineering, the official ecosystem (Claude Code, API, Agent SDK, MCP),
> community skills, real-world workflows, AI engineering, and production systems.

**Format:** Markdown (PDF-export ready via Pandoc / VS Code / Typora).
**Status:** ✅ **Complete — all 30 chapters drafted (~101,000 words).**

---

## How this book is built

- Every chapter is one Markdown file under [`chapters/`](chapters/).
- Front matter, glossary, acronyms, and references live in [`00-front-matter.md`](00-front-matter.md).
- Chapters open with objectives, prerequisites, study time, projects, exercises,
  and common mistakes; they close with a summary, cheat sheet, quiz (answers at the
  bottom), interview questions, a mini-project, and a pointer to the next chapter.
- **Accuracy policy:** Official Anthropic features are stated as fact against the
  latest available information (current to early 2026). Community tools that cannot be
  verified against documentation are marked `[UNVERIFIED]` and never fabricated.
  Time-sensitive facts (pricing, model IDs) are dated.

## Export the whole book (or any part) to PDF

```bash
# Install pandoc + a LaTeX engine once. Then, from claudeguide/:
pandoc 00-front-matter.md chapters/*.md \
  -o "Mastering-Claude.pdf" \
  --toc --toc-depth=3 --number-sections \
  -V geometry:margin=1in -V documentclass=report

# No LaTeX? Produce a self-contained HTML book instead:
pandoc 00-front-matter.md chapters/*.md -o "Mastering-Claude.html" --toc --standalone
```

Mermaid diagrams render in GitHub/VS Code preview; for PDF, use a Mermaid-aware
filter (e.g. `mermaid-filter`) or the VS Code "Markdown PDF" extension, or convert
via Typora which renders Mermaid natively.

Or simply open any `.md` file in VS Code and "Print to PDF" per chapter.

---

## Progress Tracker — ✅ Complete

Legend: ✅ done · 🚧 in progress · ⬜ not started

### Part I — Claude Fundamentals
- ✅ Ch 1 — Claude Architecture, Models & the Model Family
- ✅ Ch 2 — Reasoning, Thinking Models, Planning & Reflection
- ✅ Ch 3 — Context Windows, Long Context & Memory Concepts
- ✅ Ch 4 — Hallucinations, Strengths, Weaknesses & the Prompt Lifecycle

### Part II — Prompt Engineering
- ✅ Ch 5 — Zero/One/Few-shot, Roles, XML & Structured Prompting
- ✅ Ch 6 — Chain-of-Thought, Tree-of-Thought, Reflection & Self-Critique
- ✅ Ch 7 — Context Engineering, Prompt Chaining & Large-Project Prompting
- ✅ Ch 8 — Prompt Testing, Evaluation, Versioning & Libraries

### Part III — Claude Official Ecosystem
- ✅ Ch 9 — Claude Code
- ✅ Ch 10 — The Claude API & SDKs
- ✅ Ch 11 — Tool Use, Function Calling, Streaming & Code Execution
- ✅ Ch 12 — Claude Agent SDK & Managed Agents
- ✅ Ch 13 — Projects, Artifacts, Memory, Security & Auth

### Part IV — Model Context Protocol (MCP)
- ✅ Ch 14 — MCP Architecture, Transport, Resources, Prompts & Tools
- ✅ Ch 15 — Building, Debugging & Deploying MCP Servers
- ✅ Ch 16 — Enterprise MCP Design & Real Projects

### Part V — Claude Community Skills
- ✅ Ch 17 — Skills: what they are, structure, install, token cost
- ✅ Ch 18 — Catalog of community & official skills (verified vs unverified)

### Part VI — Claude Workflows (by role)
- ✅ Ch 19 — Engineering, DevOps, Data, PM, Security, Research workflows

### Part VII — AI Engineering
- ✅ Ch 20 — Agents, Multi-Agent Systems, RAG, Vector DBs, Knowledge Graphs

### Part VIII — System Design with Claude
- ✅ Ch 21 — Scalability, latency, queues, caching, observability

### Part IX — Token Optimization
- ✅ Ch 22 — Tokens, caching, compaction, cost engineering with benchmarks

### Part X — Enterprise Development
- ✅ Ch 23 — Monorepos, reviews, CI/CD, migration, production readiness

### Part XI — Hidden Features & Power-User Workflows
- ✅ Ch 24 — Lesser-known capabilities & misconceptions

### Part XII — Projects
- ✅ Ch 25 — Project: Build an MCP Server
- ✅ Ch 26 — Project: Build a Custom Skill
- ✅ Ch 27 — Project: AI Coding Assistant
- ✅ Ch 28 — Project: Multi-Agent System
- ✅ Ch 29 — Project: Code Review Pipeline & Automated Documentation

### Part XIII — Mastery
- ✅ Ch 30 — Cheat sheets, decision trees, tool-selection guides, capstone, interview bank

---

## Notes for the reader
- The book was drafted with a strict accuracy policy. Where an exact API signature,
  a Claude Code config path, or a community skill's provenance could not be verified,
  it is flagged in-text (`[UNVERIFIED]` or "confirm in the docs") rather than invented.
- Model IDs and pricing are dated "as of early 2026." Confirm current specifics at
  `platform.claude.com/docs` or via `GET /v1/models` before you depend on them.
- Chapters are self-contained but build on each other; read Part I first.

## Change Log
- **2026-07-13** — Book initialized. Front matter + Chapter 1 (Architecture & Models).
- **2026-07-13** — Chapter 2 (Reasoning, Thinking, Planning & Reflection).
- **2026-07-13** — Chapters 3–30 drafted (Parts I–XIII complete) via parallel
  authoring, each following the Ch 1–2 template and verified fact set. Book complete
  at ~101,000 words across 30 chapters.
