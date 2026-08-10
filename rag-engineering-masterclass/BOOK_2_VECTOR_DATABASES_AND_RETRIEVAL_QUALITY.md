# RAG Engineering Masterclass
## Book 2 — Vector Databases & Retrieval Quality

**Cross-reference, heavily:** ANN indexing *algorithms* (Flat, IVF, HNSW, quantization), hybrid
search mechanics, and RRF are fully covered in `AI_SYSTEMS_DEEPDIVE.md` §6.1 — grounded in
CampusBrain's Qdrant setup and GitaBot's FAISS index. **This book does not re-teach any
algorithm from that section.** Instead: vector databases as **deployed systems** (a completely
different set of concerns than the indexing algorithm underneath), query expansion, and how to
actually debug retrieval that's returning bad results — none of which the algorithms section
addresses.

---

## Production Story
A RAG system's HNSW index is correctly configured, the embeddings are correct, RRF is fusing
dense and sparse results correctly per `AI_SYSTEMS_DEEPDIVE.md` — and retrieval is *still*
returning irrelevant results for a specific class of query. The actual cause: the user's
question used different terminology than the source documents ("employee time off" vs. the
documents' own "leave of absence") — dense embeddings *should* bridge this synonym gap, but a
single literal query embedding sometimes doesn't capture it well enough. **This is a query
formulation problem, not an indexing algorithm problem** — no amount of HNSW tuning fixes it;
Part II's query expansion techniques do.

---

# Part I — Vector Databases as Deployed Systems

## Why "which ANN algorithm" and "which vector database" are genuinely different questions
`AI_SYSTEMS_DEEPDIVE.md` covers HNSW as an **algorithm**. A vector database is the **product**
that implements one or more such algorithms plus everything a real production system needs
around it: persistence, replication, filtering, multi-tenancy, an API, operational tooling.
Two systems using the identical underlying algorithm can differ enormously in the product
layer — this is the layer this book covers.

## The real options, compared as systems, not algorithms
| | Deployment model | Filtering | Multi-tenancy | Notable trait |
|---|---|---|---|---|
| **Qdrant** (this repo's CampusBrain) | Self-hosted or managed | Native, efficient payload filtering alongside vector search | Per-organization collections (`AI_SYSTEMS_DEEPDIVE.md`'s real example) | Rust-based, strong filtering performance |
| **Pinecone** | Fully managed only | Metadata filtering | Namespaces | No self-hosting option — a real vendor-lock-in consideration |
| **Weaviate** | Self-hosted or managed | Native, GraphQL-based query interface | Multi-tenancy as a first-class feature | Built-in hybrid search (dense + BM25) as a product feature, not something you assemble yourself |
| **pgvector** (a Postgres extension) | Runs INSIDE Postgres — no separate system at all | Full SQL `WHERE` clauses — the most flexible filtering of any option here | Just... rows in a table, scoped however your existing RLS/schema already scopes anything else | Zero new infrastructure — directly relevant to this repo, which already runs Postgres via Supabase |

## The pgvector question — a real, relevant option this repo has never needed
**This repo runs Supabase (Postgres) already.** `pgvector` would let vector search live in the
*same* database as everything else — no new service, and (genuinely notable) **RLS applies to
vector search results automatically**, exactly the same mechanism from
`supabase-engineering-masterclass` Book 2's Realtime section (RLS-scoped subscriptions), just
applied to similarity search instead. **Why CampusBrain uses Qdrant instead:** at real scale,
a purpose-built vector database's ANN implementation and filtering performance generally
outperforms pgvector's, which trades some raw performance for the simplicity of "it's just
another Postgres table." The same "reach for a new dependency only when the simpler option
is proven insufficient" instinct from `backend-engineering-masterclass`'s background-jobs
discussion applies directly here — pgvector is very often the right *starting* choice, with a
dedicated vector DB the right move once (and only once) scale or query-latency requirements
actually demand it.

## Common mistakes
- **Choosing a vector database based purely on which ANN algorithm it uses**, ignoring
  filtering performance, multi-tenancy model, and operational overhead — the algorithm is
  often the least differentiating factor between real options at this layer.
- **Reaching for a dedicated vector database by default**, without seriously evaluating
  pgvector first, when the project already runs Postgres — real, avoidable infrastructure
  overhead for a need pgvector might have fully met.
- **Not accounting for filtering performance** — a vector database that's fast at pure
  similarity search but slow when combined with metadata filters (exactly CampusBrain's
  multi-tenant, per-organization filtering need) can be the wrong choice even with a
  best-in-class raw ANN algorithm underneath.

## Mental model
**The ANN algorithm is the engine. The vector database is the whole car — how it's fueled,
serviced, and driven day to day matters as much as raw engine specs, and sometimes more.**

## Cheat sheet
```
Qdrant → self-hosted/managed, strong native filtering — this repo's real choice for CampusBrain
Pinecone → managed only, real vendor lock-in consideration
Weaviate → built-in hybrid search as a product feature, not assembled by hand
pgvector → runs INSIDE Postgres, RLS applies automatically, zero new infra — evaluate FIRST if already on Postgres
```

## Exercise
This repo already runs Supabase/Postgres. Argue the case for migrating CampusBrain from Qdrant
to pgvector — what would you gain (operational simplicity, automatic RLS), and what specific,
measurable thing would you need to verify first (filtering performance at real scale) before
actually recommending the migration.

---

# Part II — Query Expansion & Multi-Query Retrieval

## The problem this solves — restated from the Production Story
A single literal user query, embedded once, sometimes misses relevant content phrased with
different terminology — dense embeddings help with synonym-level gaps but aren't a complete
fix, especially for genuinely different phrasings of the same underlying need.

## Query expansion — generating variations before retrieving
Use an LLM call to generate 2-4 **rephrased or related versions** of the original query
("employee time off" → also search for "leave of absence," "PTO policy," "vacation days"),
retrieve for **each**, then merge/deduplicate the combined result set (via RRF, the same
fusion mechanism `AI_SYSTEMS_DEEPDIVE.md` already covers for combining dense+sparse — now
applied to combining multiple *query variants* instead of multiple *retrieval methods*).

## HyDE (Hypothetical Document Embeddings) — a genuinely clever inversion
Instead of embedding the user's literal question, prompt an LLM to generate a **hypothetical
answer** to the question first, then embed *that* generated answer and use it to search. **Why
this works:** a real document's content is much more likely to be semantically similar to a
plausible *answer* than to a *question* about it — questions and their answers are often
phrased quite differently, and HyDE closes that specific gap by searching with
answer-shaped text instead of question-shaped text.

## The real cost — worth stating honestly
Both techniques add **at least one extra LLM call** before retrieval even happens — real
latency and cost, on every single query. **The practical rule:** worth it when retrieval
quality on ambiguous or terminology-mismatched queries is measurably (per Part III's debugging
approach, and `AI_SYSTEMS_DEEPDIVE.md`'s recall@k metric) a real, observed problem — not a
default to reach for on every RAG system regardless of whether simple single-query retrieval
was already working fine.

## Common mistakes
- **Adding query expansion reflexively** without first measuring whether single-query
  retrieval was actually the bottleneck — real added latency/cost for a problem that might not
  exist for your actual query distribution.
- **Not deduplicating across expanded queries' results** — the same document surfacing
  multiple times from different query variants, without merging, can skew relevance ranking
  and waste context-window budget on redundant chunks.

## Mental model
**A single query is one person asking one question one way. Query expansion is asking the
same question five different ways and combining everyone's answers — more thorough, more
expensive, worth it exactly when one phrasing genuinely wasn't reaching everything relevant.**

## Cheat sheet
```
Query expansion → LLM generates query variants, retrieve for each, fuse results (RRF)
HyDE → embed a hypothetical ANSWER instead of the question — closes the question/answer phrasing gap
Both cost an extra LLM call BEFORE retrieval — measure the actual problem before adding either
```

## Exercise
For CampusBrain's real domain (university knowledge base, per `RESUME_DEFENSE_PACK_2.md`),
give one concrete example query where a student's literal phrasing would likely miss relevant
content phrased differently in official documents — and explain whether query expansion or
HyDE would close that specific gap better.

---

# Part III — Debugging Bad Retrieval

## The systematic diagnostic order
When retrieval returns poor results, check in this order — each step rules out a distinct
layer, from cheapest-to-check to most expensive:
1. **Was the document actually ingested correctly?** — Book 1's entire subject; a garbled or
   empty extraction poisons everything downstream regardless of how good retrieval is
2. **Was it chunked sensibly?** — a chunk boundary splitting the one sentence that actually
   answers the query, per `AI_SYSTEMS_DEEPDIVE.md`'s chunking discussion
3. **Does the embedding actually capture the right meaning?** — spot-check by embedding the
   query and the expected-relevant chunk separately, compute cosine similarity directly, and
   confirm it's meaningfully high — if it isn't, the embedding model itself may be a poor fit
   for this domain's specific vocabulary
4. **Is the ANN index actually finding true nearest neighbors?** — a misconfigured `ef_search`
   (HNSW) trades recall for speed more aggressively than intended; compare against a brute-
   force exact search on the same query to isolate whether the index itself is the problem
5. **Is fusion (RRF) combining dense+sparse sensibly for this specific query?** — a
   query that's genuinely keyword-heavy (an exact product code) may be dominated by sparse
   results appropriately; a genuinely semantic query dominated unexpectedly by keyword matches
   is a real signal worth investigating

## The single most useful debugging technique: isolate each stage independently
Run the failing query through **only** dense retrieval, **only** sparse retrieval, and the
**fused** result, separately — comparing all three tells you immediately whether the problem
is in one specific retrieval method or in the fusion step itself, rather than debugging the
combined pipeline as one opaque black box.

## Common mistakes
- **Debugging retrieval by only ever looking at final fused results** — exactly the same
  "debug the whole pipeline as one opaque unit" mistake this entire documentation set warns
  against elsewhere (agent trace debugging, CI pipeline debugging) — isolate stages first.
- **Assuming a retrieval quality problem is always an embedding or index problem** without
  first ruling out ingestion (Book 1) — the cheapest, most common real cause, and the last
  thing most engineers think to check first.
- **Not spot-checking embedding similarity directly** for a suspected bad match — trusting the
  full pipeline's output without ever verifying the actual cosine similarity between a query
  and its expected-relevant chunk in isolation.

## Mental model
**Debugging retrieval is exactly like debugging a request through a multi-service backend
(`codebase-reverse-engineering-series` Book 2's request-flow diagram) — trace it stage by
stage, from ingestion through embedding through indexing through fusion, and isolate which
specific stage is where reality diverges from what you expected, rather than guessing at the
whole pipeline from its final output alone.**

## Cheat sheet
```
Diagnostic order: ingestion → chunking → embedding similarity (spot-check directly) → ANN
index (compare vs brute-force) → fusion (RRF) — cheapest/most-likely first
Run dense-only, sparse-only, and fused retrieval SEPARATELY on a failing query — isolates the stage
Most common real cause: ingestion (Book 1), not the retrieval algorithm — check it FIRST
```

## Exercises
1. For a real or hypothetical failing query in a RAG system you have access to, run the
   5-step diagnostic order above. Document which stage the actual problem was in.
2. Compute cosine similarity directly between a query embedding and an expected-relevant
   chunk's embedding, outside the full retrieval pipeline. If it's lower than expected, what
   does that specifically tell you versus a high similarity score paired with poor final
   results?

---

# Series Roadmap
- Book 1 — Document Processing & Ingestion
- **Book 2 (this book)** — Vector Databases & Retrieval Quality
- **Book 3** — Generation, Citations & Production
