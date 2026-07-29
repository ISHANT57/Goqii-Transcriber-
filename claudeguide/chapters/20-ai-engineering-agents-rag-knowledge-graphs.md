# Chapter 20 — AI Engineering: Agentic AI, Multi-Agent Systems, RAG, Vector DBs & Knowledge Graphs

> **Part VII — AI Engineering · Chapter 20 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Decide, deliberately, between a **single call**, a **fixed workflow**, and an
   **agent** — and articulate the cost and reliability trade-offs of each.
2. Design a **multi-agent system** with an orchestrator and specialists, and explain
   why **fresh-context adversarial verification** beats self-review for correctness.
3. Build a **RAG pipeline** end to end — chunking, embeddings, retrieval, re-ranking,
   and assembling context — and know which stage is failing when answers are wrong.
4. Explain what a **vector database** is, why it exists, and its trade-offs versus
   alternatives; and when a **knowledge graph** is the better retrieval substrate.
5. Reason about the **long-context vs. RAG** trade-off and choose per workload.
6. Apply core **AI software architecture** principles: memory, tool selection, and
   verification as first-class design concerns.

## Prerequisites
- Chapters 1–2 (model family, three levers, thinking/effort, the four cognitive
  moves — especially *external critique*).
- Chapter 19 (the AI-Engineer workflow this chapter expands).
- Familiarity with tool use / the agent loop at a high level (Chapters 11–12).

## Estimated study time
- **Reading:** 70–85 minutes. **With projects/exercises:** ~3.5 hours.

## Practical projects
- **P20.1** — Build a minimal RAG pipeline over a folder of docs (chunk → embed →
  retrieve → answer) and measure answer quality with and without a re-ranking step.
- **P20.2** — Build a two-agent "builder + adversarial verifier" system for a coding
  task and compare its correctness to a single-agent baseline.

## Exercises
Six, from recall to an architecture decision.

## Common mistakes this chapter inoculates against
- Building an **agent** when a single call or a fixed workflow would be cheaper and
  more reliable.
- Trusting **self-review** for correctness instead of an independent verifier.
- Blaming "the model" when the real failure is **retrieval** (wrong chunks in context).
- Treating a **vector database** as magic rather than an approximate-nearest-neighbor
  index with real trade-offs.
- Dumping a whole corpus into a **1M-token** window "to be safe" and paying for it on
  every request.

---

## 20.1 Three shapes of an AI system: call, workflow, agent

Before writing any code, decide the *shape*. Getting this wrong is the most expensive
mistake in AI engineering — usually in the direction of building an agent when you
didn't need one.

| Shape | What it is | Reliability | Cost/latency | Use when |
|---|---|---|---|---|
| **Single call** | One `/v1/messages` request | Highest (deterministic path) | Lowest | The task fits in one prompt: summarize, classify, extract, rewrite |
| **Workflow** | A *fixed*, code-defined sequence of calls | High (you control the path) | Predictable | Steps are known in advance: draft→critique→revise, extract→validate→store |
| **Agent** | The **model decides** which tools to call in a loop toward a goal | Lower (dynamic path) | Highest, variable | The path *can't* be known ahead of time: debugging, research, open-ended tasks |

> **The defining line.** In a **workflow**, *you* wrote the control flow; the sequence
> of steps is fixed in code. In an **agent**, *the model* chooses the next action from
> a set of tools, in a loop, until it decides the goal is met (Chapter 12). Agents buy
> flexibility with reliability and cost — every extra autonomous step is another chance
> to go wrong and another bill.

**The decision rule:** *use the least powerful shape that solves the task.* Reach for a
single call first; add a fixed workflow when you need multiple *known* stages; build an
agent only when the required steps genuinely cannot be enumerated in advance.

```mermaid
flowchart TD
    A[New task] --> B{Fits in one<br/>prompt?}
    B -- yes --> C[Single call]
    B -- no --> D{Are the steps<br/>known in advance?}
    D -- yes --> E[Fixed workflow]
    D -- no --> F{Does it need dynamic<br/>tool selection to reach the goal?}
    F -- no --> E
    F -- yes --> G[Agent]
```

When you *do* build an agent, the levers from Chapter 1–2 still apply: pick the tier
per role (a cheap model can often drive the loop while an expensive one handles hard
sub-steps), and tune `effort` — `xhigh` for the hard agentic core, `low` for
subagents.

---

## 20.2 Multi-agent systems: orchestrator + specialists

A **multi-agent system** decomposes a large goal across several agents, each with a
narrow role, coordinated by an **orchestrator**. The orchestrator plans, delegates
sub-tasks to specialists, and integrates their results. Specialists each get a *clean,
focused context* — which is the real win: instead of one agent juggling a 500K-token
soup of unrelated concerns, each sub-agent sees only what its job needs.

```mermaid
flowchart TD
    U[User goal] --> O[Orchestrator<br/>plan & delegate]
    O --> R[Researcher agent<br/>gather sources]
    O --> B[Builder agent<br/>produce the work]
    R --> B
    B --> V[Verifier agent<br/>FRESH context · adversarial]
    V -->|defects found| B
    V -->|clean| O
    O --> A[Integrated answer]
```

### Why fresh-context adversarial verification wins

Recall the Chapter 2 distinction: **self-reflection** improves an answer *within its
own worldview*; **external critique** attacks it *from outside*. A verifier agent that
starts with **fresh context** and an adversarial instruction — "assume there is at
least one defect; find it" — doesn't share the builder's blind spots or its
assumptions, so it catches error classes self-review structurally cannot. This is the
single most important architectural pattern for correctness in agentic systems.

**When multi-agent is worth it:** genuinely parallel sub-tasks (research fan-out),
tasks needing independent verification (code, facts, security), and workloads where
context isolation prevents interference. **When it isn't:** simple tasks — the
coordination overhead (extra calls, latency, tokens, and failure modes) can *cost more
than it buys*. A single well-prompted call with a self-critique step beats a five-agent
system on an easy problem. Multi-agent systems also multiply token spend; budget for it.

---

## 20.3 Memory systems

Agents that run longer than one context window need **memory** — a way to carry
knowledge across turns, sessions, or the context limit. Three layers, roughly:

- **In-context memory** — the conversation itself. Fast and lossless but bounded by
  the window, and it decays in quality as it fills ("lost in the middle," Chapter 3).
- **External memory** — durable stores the agent reads/writes via tools: a scratchpad
  file, a database, a vector store of past interactions. Survives across sessions.
- **Context management** — techniques that keep the working window effective:
  **compaction** (summarizing older turns to reclaim space), **context editing**
  (pruning stale tool results), and **prompt caching** (Chapter 22) to avoid re-paying
  for stable prefixes.

The engineering point: **memory is retrieval.** Deciding *what* to pull back into
context, and *when*, is the same problem RAG solves — which is the next section.

---

## 20.4 RAG end to end

**Retrieval-Augmented Generation (RAG)** retrieves the relevant pieces of a knowledge
source and places them in context so the model answers from **ground truth** rather
than frozen training knowledge. It is the standard cure for two failure modes from
Chapter 1: the **training cutoff** (the model doesn't know recent or private facts) and
**hallucination** (given the real text, the model quotes it instead of inventing).

```mermaid
flowchart LR
    subgraph Index [Index time · offline]
        D[Documents] --> C[Chunk]
        C --> E1[Embed chunks]
        E1 --> V[(Vector DB)]
    end
    subgraph Query [Query time · per request]
        Q[User question] --> E2[Embed query]
        E2 --> S[Similarity search<br/>top-K]
        V --> S
        S --> RR[Re-rank<br/>top-N]
        RR --> P[Assemble context]
        P --> M[Claude answers<br/>grounded + cited]
    end
```

Walk the stages — and note *which failure each stage causes* when done badly:

1. **Chunking.** Split documents into passages (a few hundred tokens, often with
   overlap, ideally on semantic boundaries — headings, paragraphs). *Chunks too big*
   dilute relevance and waste context; *too small* sever the meaning across the split.
   Most "RAG doesn't work" complaints are really chunking problems.
2. **Embeddings.** Convert each chunk to a vector (a list of numbers) with an embedding
   model, such that semantically similar text lands **near** in vector space. Index
   time is offline; you embed once and reuse.
3. **Retrieval.** Embed the query the *same* way and find the top-K nearest chunks by
   similarity (cosine/dot-product). This is an **approximate nearest neighbor (ANN)**
   search — fast, but approximate.
4. **Re-ranking.** Similarity retrieval is cheap but coarse. A **re-ranker** (a
   cross-encoder or an LLM-as-judge) rescores the top-K against the query and keeps the
   best N. This step disproportionately improves answer quality — measure it (P20.1).
5. **Assemble context + generate.** Put the top-N chunks in the prompt with the
   question and instruct the model to **answer only from the provided sources and
   cite them.** Grounding + citation is what turns retrieval into *trustworthy* output.

> **Diagnostic discipline:** when a RAG answer is wrong, don't tune the *generation*
> prompt first. Check retrieval: **were the right chunks even in context?** If the
> answer isn't in the retrieved passages, no amount of model quality or effort saves
> you. Retrieval quality is the ceiling on RAG quality.

**Hybrid retrieval** — combining vector similarity with keyword/BM25 search — often
beats either alone, because embeddings capture meaning while keyword search nails exact
identifiers (error codes, names, SKUs) that embeddings blur.

---

## 20.5 Vector databases

A **vector database** stores embeddings and answers "which vectors are most similar to
this one?" quickly, at scale, using an ANN index (HNSW, IVF, and similar). That's the
whole job: **similarity search over embeddings.**

**Why not a plain database?** A relational DB matches *exact* values; a vector DB
matches *semantic proximity* in high-dimensional space, and does it in sub-linear time
via specialized indexes. Brute-force cosine similarity over millions of vectors per
query is too slow; the ANN index is the point.

| Option | Shape | Good when | Trade-off |
|---|---|---|---|
| Dedicated vector DB | Purpose-built service | Large corpora, heavy query load, filtering | Another system to run/pay for |
| Vector extension on your existing DB | e.g. a Postgres extension | You already run that DB; moderate scale | May not match a specialist at extreme scale |
| In-memory/library index | Embedded ANN library | Prototypes, small/static corpora | No durability/scaling on its own |
| No vector DB (long context) | Put docs directly in the window | Small, stable doc set | Cost per request; window limits |

*(Specific products exist in each category; the trade-offs matter more than brand
names — choose by scale, existing stack, and filtering needs.)*

**Trade-offs to hold in mind:** ANN is *approximate* (tune recall vs. speed); indexes
cost memory and must be rebuilt/updated as data changes; and metadata **filtering**
(e.g. "only this tenant's docs") interacts non-trivially with ANN — verify it's both
correct and fast for your access patterns.

---

## 20.6 Knowledge graphs

A **knowledge graph** stores information as **entities (nodes)** and **relationships
(edges)** — "Drug A *inhibits* Enzyme B," "Person X *works at* Company Y." Where vector
search retrieves by *fuzzy similarity*, a graph retrieves by *explicit structure*: you
can traverse multi-hop relationships ("which drugs interact with anything Person X was
prescribed?") that similarity search cannot express.

| | Vector retrieval | Knowledge graph |
|---|---|---|
| Retrieves by | Semantic similarity | Explicit relationships |
| Best for | "Find text like this" | "How is X connected to Y?" multi-hop |
| Weakness | Can't do structured multi-hop reasoning | Requires building/maintaining the graph |
| Freshness | Re-embed changed docs | Update nodes/edges |

They compose. **GraphRAG**-style systems use a graph to find the *right* connected
entities, then retrieve the associated text chunks — structure for navigation, vectors
for content. Use a graph when your questions are fundamentally *relational* and the
relationships are worth the cost of extracting and maintaining.

---

## 20.7 Long context vs. RAG

Top-tier Claude models offer a **1M-token** window (Chapter 1), which tempts a
seductive simplification: *skip retrieval, just put everything in context.* Sometimes
that's right. Often it isn't.

| Dimension | Long context (stuff it in) | RAG (retrieve then answer) |
|---|---|---|
| Setup cost | Near zero | Pipeline to build/maintain |
| Per-request cost | High — you pay for all tokens every call | Low — only the retrieved chunks |
| Scale ceiling | Bounded by the window | Effectively unbounded corpus |
| Freshness | Re-send updated docs | Re-index changed docs |
| Attention quality | Degrades in huge windows ("lost in the middle") | Focused: only relevant chunks |
| Precision | Model must find the needle itself | Retrieval isolates the needle |

**Rule of thumb:** if the relevant material is **small and stable**, long context is
simpler and often better — no retrieval failure modes. If it's **large, changing, or
multi-tenant**, RAG wins on cost, scale, and precision. Prompt caching (Chapter 22)
shifts the math for a *stable* large document you query repeatedly. The two also
combine: retrieve a shortlist, then give the model generous context on just those.

---

## 20.8 AI software architecture principles

Zooming out, a durable AI system rests on a few principles this chapter has been
building toward:

1. **Choose the simplest shape** (call < workflow < agent). Complexity is a liability
   to justify, not a default.
2. **Make verification a first-class component**, ideally fresh-context and adversarial
   — not an afterthought bolted onto the end.
3. **Ground, don't trust.** Prefer retrieved facts + citations over the model's
   memory whenever correctness matters.
4. **Route models and effort per step.** Cheap tier drives loops and subagents;
   expensive tier handles the hard core and the review.
5. **Design tool interfaces deliberately.** Fewer, well-described, hard-to-misuse tools
   beat a sprawling toolbox; a bad tool description degrades every call that sees it.
6. **Treat context as a managed budget**, not a bucket to fill — retrieval, compaction,
   and caching are how you keep the window effective.
7. **Instrument and evaluate.** You cannot tune retrieval, effort, or model routing
   without measuring the quality each buys.

---

## 20.9 Worked example: a grounded support assistant

Ticket: *"Build an assistant that answers customer questions over our (large, weekly-
changing) product docs, and never invents policy."*

- **Shape:** not an agent — the steps are known. A **workflow**: retrieve → answer →
  cite. (§20.1)
- **Corpus is large and changing** → **RAG over a vector DB**, not long context.
  (§20.7) Chunk on headings with overlap; embed; index. (§20.4)
- **Retrieval:** hybrid (vector + keyword for SKUs/error codes), top-K, then
  **re-rank** to top-N. (§20.4–20.5)
- **Generation:** **Sonnet 5, medium**, instructed to answer *only* from retrieved
  chunks and cite them; if the answer isn't present, say so. (Grounding beats guessing.)
- **Verification for risky answers** (refunds, security): a **fresh-context Opus
  critique** — "does this contradict the cited sources or invent policy?" (§20.2)
- **Escalation:** if retrieval returns nothing relevant, hand off to a human rather
  than let the model improvise.

Notice every earlier section shows up: shape choice, RAG stages, vector DB, long-
context trade-off, fresh-context verification, and per-step model routing.

---

## Summary

- Pick the **simplest shape**: single **call** < fixed **workflow** < **agent**. An
  agent (model chooses tools in a loop) buys flexibility with reliability and cost —
  use it only when the steps can't be known in advance.
- **Multi-agent systems** put an orchestrator over specialists; the highest-value
  pattern is a **fresh-context, adversarial verifier**, because external critique
  catches what self-review structurally can't. Don't over-engineer easy tasks.
- **RAG** grounds the model in truth: **chunk → embed → retrieve → re-rank → assemble
  context → generate with citations.** Retrieval quality is the ceiling on answer
  quality — debug retrieval before generation.
- A **vector database** is an ANN index over embeddings; it exists because semantic
  similarity search at scale needs specialized indexes, with approximate-recall and
  maintenance trade-offs.
- **Knowledge graphs** retrieve by explicit relationships and enable multi-hop
  reasoning vectors can't; they compose with RAG (GraphRAG).
- **Long context vs. RAG** is a cost/scale/precision trade-off: small+stable favors
  long context; large+changing favors RAG. They also combine.
- Durable AI architecture = simplest shape + first-class verification + grounding +
  per-step routing + deliberate tools + managed context + evaluation.

## Key takeaways
1. Agent ≠ default. Justify every step of autonomy against a workflow or a call.
2. For correctness, add an **independent, fresh-context** verifier — not self-review.
3. When RAG is wrong, suspect **retrieval** first, not the model.
4. A vector DB is an approximate similarity index with real trade-offs, not magic.
5. Don't fill a 1M window "to be safe" — you pay for it, and attention degrades.

## Cheat sheet

| You want… | Reach for… |
|---|---|
| Task fits one prompt | Single call |
| Known multi-stage pipeline | Fixed workflow |
| Steps can't be known ahead | Agent |
| Correctness on agent output | Fresh-context adversarial verifier |
| Answers over private/changing docs | RAG (chunk→embed→retrieve→re-rank→cite) |
| Better RAG quality, cheaply | Add a **re-ranking** step; try hybrid retrieval |
| Semantic search at scale | Vector DB (ANN index) |
| Multi-hop "how is X related to Y" | Knowledge graph (or GraphRAG) |
| Small, stable doc set | Long context (skip retrieval) |
| Wrong RAG answer | Check retrieval **before** touching the prompt |

## Quiz (answers below)
1. Give the one-line rule for choosing between a call, a workflow, and an agent.
2. What structurally distinguishes a workflow from an agent?
3. Why does a fresh-context verifier catch bugs self-reflection misses?
4. List the five stages of a RAG pipeline in order.
5. A RAG answer is wrong. What do you inspect *first*, and why?
6. Name one case where long context beats RAG and one where RAG beats long context.

## Interview questions (what a strong answer covers)
1. **"When would you build an agent vs. a workflow vs. a single call?"** — Least-
   powerful-shape rule; agent only when steps can't be enumerated; agents cost
   reliability and money per autonomous step.
2. **"Walk me through a RAG pipeline and where it fails."** — Chunk/embed/retrieve/
   re-rank/generate+cite; chunking and retrieval are the usual culprits; retrieval
   quality caps answer quality; hybrid + re-rank help.
3. **"Why multi-agent, and what's the key correctness pattern?"** — Context isolation,
   parallelism, independent verification; **fresh-context adversarial** review beats
   self-review; but coordination overhead can cost more than it buys on simple tasks.
4. **"What is a vector database and why not use Postgres?"** — ANN index over
   embeddings for semantic similarity at scale; exact-match DBs can't do proximity in
   high-dim space efficiently; note ANN/recall/maintenance trade-offs (and that a
   vector *extension* may suffice at moderate scale).
5. **"Long context or RAG?"** — Small+stable → long context; large+changing+multi-
   tenant → RAG; cost/scale/precision/attention trade-offs; caching and hybrids.

## Practice exercises
1. **(Recall)** Draw the call/workflow/agent decision tree from memory.
2. **(Mechanism)** Explain, in embedding terms, why keyword search sometimes beats
   vector search for exact identifiers — and why hybrid helps.
3. **(Diagnosis)** A RAG bot confidently cites a policy that doesn't exist. Walk the
   pipeline and name the two most likely broken stages.
4. **(Design)** Architect a multi-agent research assistant; mark where the fresh-
   context verifier sits and what it's instructed to do.
5. **(Trade-off)** A 400-page, rarely-changing manual is queried 10K times/day. Argue
   long-context-plus-caching vs. RAG and pick one.
6. **(Judgment)** A teammate proposes a six-agent system for classifying support
   tickets into three buckets. Push back with a simpler shape and justify it.

## Mini-project — "RAG with a verifier"
Build P20.1's minimal RAG pipeline over a folder of docs, then bolt on P20.2's
verifier: after the grounded answer, run a **fresh-context** critique ("does this claim
appear in the cited chunks? flag anything unsupported"). Measure three things: (1)
answer quality with vs. without re-ranking, (2) how often the verifier catches an
ungrounded claim, and (3) the token cost of adding verification. You'll have built, in
miniature, the grounded-and-verified architecture that Part XII scales to production.

---

### Quiz answers
1. **Use the least powerful shape that solves the task** — call first, workflow for
   known multi-stage pipelines, agent only when steps can't be known in advance.
2. In a **workflow** you wrote the control flow (fixed steps); in an **agent** the
   *model* chooses the next tool in a loop until it judges the goal met.
3. It starts with **fresh context** and an adversarial goal, so it doesn't share the
   builder's assumptions/blind spots — it attacks the answer from outside.
4. **Chunk → embed → retrieve (top-K) → re-rank (top-N) → assemble context & generate
   with citations.**
5. **Retrieval** — whether the correct chunks were even in context; retrieval quality
   is the ceiling on answer quality, so no prompt/model tuning fixes missing evidence.
6. Long context wins for a **small, stable** doc set (simpler, no retrieval failures);
   RAG wins for a **large, changing, or multi-tenant** corpus (cost, scale, precision).

---

**Next:** Chapter 21 — *Prompt Engineering at Depth*, where we turn the grounding and
verification patterns of this chapter into concrete prompt structure: system-prompt
design, few-shot and example selection, output contracts, and the prompt patterns that
make agents and RAG reliable.
