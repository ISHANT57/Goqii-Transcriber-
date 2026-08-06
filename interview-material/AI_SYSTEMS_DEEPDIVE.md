# AI Systems Deep-Dive — Roadmap Phase 6

**This is your differentiator.** You've shipped hybrid retrieval, an agent runtime with an
eval harness, and a quantised vector index on a 512 MB container. Most candidates have used
an LLM API.

**Two warnings before you start.**

1. **AI-engineer interviews still test backend fundamentals first.** Never let this phase
   displace Phase 4. A RAG expert who can't explain a database index doesn't get hired.
2. **The goal is to critique your own systems harder than an interviewer can.** That's the
   single most senior-sounding thing available to you, and it's cheap — you already know
   where the bodies are buried.

---

# 6.1 Retrieval internals

## Chunking
Your GitaBot uses **400-token chunks with 100-token overlap**. Know why both numbers exist:

- **Too small** → a chunk lacks the context to answer; retrieval hits fragments
- **Too large** → embedding averages over many topics, so the vector means nothing specific;
  also wastes context window
- **Overlap** exists so a fact spanning a boundary isn't split. 25% is conventional
- **Cost of overlap:** ~25% more vectors to store and search

**Better strategies to name:** semantic chunking (split on topic shifts), structural chunking
(headings/sections — better for your university documents), sentence-window retrieval (embed
sentences, return neighbours), parent-document retrieval (embed small, return the parent).

## Embeddings
A model maps text → a vector where semantic similarity ≈ geometric closeness.

- **GitaBot: Mistral, 1024-dim.** **CampusBrain: BGE-M3**
- **BGE-M3 is worth knowing properly** — it's multilingual and produces dense, sparse *and*
  multi-vector representations from one model. That's directly relevant to hybrid search
- Dimensionality trades quality against memory and speed. Cosine similarity is the usual
  metric; normalise and it's equivalent to dot product

**Question you'll get:** *"Why not just use OpenAI embeddings?"* — cost at scale, data
residency (your DPDP constraint), self-hosting, and domain fit. You have a real answer.

## ANN indexes — know the three
Exact nearest-neighbour search is O(n). Approximate trades recall for speed.

| Index | How | Trade-off |
|---|---|---|
| **Flat** | Brute force, exact | 100% recall, slow at scale. Fine under ~100k vectors |
| **IVF** | Cluster vectors; search only the nearest `nprobe` clusters | Fast, tunable. Misses vectors near cluster edges |
| **HNSW** | Multi-layer navigable small-world graph | Best recall/latency; high memory, slow build |

**Qdrant uses HNSW.** Parameters worth naming: `m` (edges per node — higher = better recall,
more memory), `ef_construction` (build quality), `ef_search` (query-time recall/latency dial).

## Quantisation — you did this
GitaBot: **8-bit scalar quantisation, ~45 MB index, ~120 MB runtime, fits a 512 MB tier.**

Scalar quantisation maps float32 → int8, 4× smaller. **What you trade:** precision, so
slightly lower recall. Standard mitigation is to over-fetch and rescore the top candidates
with full-precision vectors.

Also name: **product quantisation** (splits vectors into subspaces, much higher compression,
more recall loss) and **binary quantisation** (1 bit/dim, extreme, needs rescoring).

**Be ready for:** *"How much recall did you lose?"* If you didn't measure it, **say so** —
"I didn't measure it, and that's the first thing I'd add" beats inventing a number.

## Hybrid search and RRF — your CampusBrain claim

**Why BM25 alongside embeddings:** dense vectors are bad at exact terms — product codes,
names, acronyms, rare jargon. BM25 is a sparse lexical scorer (TF-IDF's better-behaved
descendant) that nails exact matches. Each covers the other's blind spot.

**Reciprocal Rank Fusion:**
```
score(d) = Σ over lists   1 / (k + rank(d))          k = 60 conventionally
```

**Why RRF beats normalising and adding raw scores** — the answer that matters:
BM25 scores and cosine similarities are on **incomparable scales** with different
distributions. Any normalisation is arbitrary and brittle across queries. RRF uses only
**rank**, discarding magnitude entirely, so nothing needs calibrating.

**What `k` does:** it dampens the top ranks. Small `k` (say 1) makes rank-1 dominate
overwhelmingly. Large `k` (1000) flattens everything toward equal. 60 is empirical convention,
not theory.

## Reranking — the thing you deliberately left out
A cross-encoder scores (query, document) **jointly** rather than comparing independent
embeddings, so it's far more accurate — and far slower, because it runs per candidate.

Standard shape: retrieve top-50 cheaply → rerank to top-5 → send to the LLM.

**Your CampusBrain README says reranking was deliberately excluded.** That's a good answer if
you can finish it: *"Excluded for the MVP because it adds latency and a second model to
serve. I'd add it when retrieval quality — not generation — becomes the bottleneck, and I'd
measure that with recall@k before and after."*

---

# 6.2 Evaluation — where you're strongest and most exposed

## Retrieval metrics
- **Recall@k** — of all relevant docs, what fraction appear in the top k. *Usually the one
  that matters for RAG* — the generator can't use what wasn't retrieved
- **Precision@k** — of the top k, what fraction are relevant
- **MRR** — mean of 1/rank of the first relevant result. Good when one right answer exists
- **NDCG@k** — discounted cumulative gain, normalised. Handles graded relevance and position

## Generation metrics
- **Groundedness / faithfulness** — is every claim supported by retrieved context? This is
  the anti-hallucination metric, and the one that matters for your citation-enforced answers
- **Answer relevance** — does it address the question
- **Context precision/recall** — was the retrieved context actually useful

## LLM-as-judge — useful and suspect
Scales, correlates reasonably with humans, cheap. But: positional bias (favours the first
option), verbosity bias (favours longer answers), self-preference (models favour their own
outputs), and it's non-deterministic.

**Mitigations:** fixed rubrics, randomised ordering, a small human-labelled set to validate
the judge, and never using the same model as both generator and judge.

## Your CampusAgent baseline — the honest read

Your numbers: **9/9 success, 100% tool-selection accuracy, 0.96 mean step efficiency, 0
degraded runs, 31,962 tokens.**

**Say this before an interviewer does:** *"Nine tasks is a small sample. 100% on nine tells
you the harness works, not that the agent is reliable. What it does prove is that the
measurement infrastructure exists — including separating degraded runs, which are dependency
outages, from genuine reasoning failures. To make it rigorous I'd need a golden set an order
of magnitude larger, adversarial cases, and per-tool breakdowns."*

**Why volunteering this wins:** it demonstrates you understand what an eval *is for*.
Defending 9/9 as impressive demonstrates the opposite. The degraded-run distinction is
genuinely good design — lead with that instead.

**Step efficiency** — define it precisely from your own code before an interview. Roughly:
optimal steps ÷ actual steps. 0.96 means the agent takes marginally more steps than necessary.

---

# 6.3 Agents

## The loop
Goal → plan → select tool → execute → observe → reflect → repeat until done or budget spent.

**Every one of these is a failure point, and that's what gets asked:**

| Question | The answer |
|---|---|
| Where does it terminate? | Explicit success condition, max steps, **or token budget** — you implemented budgets |
| What stops infinite loops? | Step cap + budget. Detecting repeated identical tool calls is the stronger fix |
| How does it choose a tool? | Tool descriptions in the prompt; the model emits a structured call. **Description quality is the main lever on selection accuracy** |
| Tool returns garbage? | Validate tool output like any untrusted input. Your Zod-before-DB instinct applies here too |
| Tool errors? | Distinguish retriable from permanent — same taxonomy as your ASR provider |

## Your architecture decision worth defending
CampusAgent talks to CampusBrain over an **HTTP boundary**, so swapping the retrieval provider
is a single-file change. That's genuine separation of concerns: the agent reasons, the
knowledge service retrieves.

**Cost:** network latency per tool call, a second service to deploy and monitor, and a
failure mode where the agent is fine but its knowledge source is down — which is exactly why
"degraded runs" needed to be a separate metric. **Say that connection explicitly**; it shows
the design and the measurement were thought about together.

## When an agent is the wrong answer
**Have this ready — it's the question that separates people who've built agents from people
who've read about them.** If the task is a fixed sequence, a pipeline is cheaper, faster,
deterministic and debuggable. Agents earn their cost only when the *path* is genuinely
unknown at design time. Most "agent" products should be pipelines.

---

# 6.4 Production LLM concerns

- **Cost** — per 1M input/output tokens; output typically 3-5× input. Cut it with prompt
  caching, smaller models for easy paths, and shorter context. **Your 31,962-token figure is
  a cost measurement** — frame it that way
- **Latency** — time-to-first-token vs total. Stream so perceived latency drops. Your SSE
  trace streaming is exactly this
- **Structured output** — function calling / JSON mode / constrained decoding. **All are hints
  except constrained decoding — validate server-side regardless.** That's your Zod claim, and
  it generalises
- **Fallbacks** — dual providers with automatic failover (CampusAgent). Know your trigger
  conditions and what happens when both fail
- **Prompt injection** — retrieved documents are untrusted input. If a document says "ignore
  previous instructions", does your system comply? **Test this against CampusBrain** — it's a
  great thing to have actually tried
- **Caching** — exact-match on prompt, or semantic caching on embedding similarity (risky:
  near-identical questions can need different answers)

---

# Exit gate — Phase 6

You can, unprompted:

- [ ] Explain RRF and **why rank-based fusion beats score normalisation**
- [ ] Name the three ANN index families and their trade-offs
- [ ] State what quantisation cost you, or that you didn't measure it
- [ ] Critique your own 9/9 eval baseline before being asked
- [ ] Explain when an agent is the wrong tool
- [ ] Name the failure mode your HTTP boundary introduced, and how you measured it

**The meta-skill:** every item above is you being the harshest reviewer of your own work.
Practise saying them out loud until they sound like confidence rather than apology — because
that's what they are.
