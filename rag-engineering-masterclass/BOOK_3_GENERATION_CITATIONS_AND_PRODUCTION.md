# RAG Engineering Masterclass
## Book 3 — Generation, Citations & Production

**Cross-reference:** evaluation metrics (recall@k, faithfulness, the honest small-sample
critique) are fully covered in `AI_SYSTEMS_DEEPDIVE.md` §6.2 — not repeated here. This book
covers what happens **after** good chunks are retrieved (Book 2) — how they actually become a
prompt, how citations are verified rather than just requested, hallucination reduction as an
assembled toolkit rather than one technique, and what changes once a RAG index is live in
production for months, not a demo run once.

---

## Production Story
A RAG system retrieves five genuinely relevant chunks for a user's question. The generated
answer is still wrong — not because retrieval failed, but because the five chunks were
concatenated in retrieval-score order, burying the single most directly relevant chunk in the
**middle** of the assembled context (`genai-engineering-masterclass` Book 1's "lost in the
middle" effect, now showing up specifically inside a RAG pipeline's context-assembly step, not
just a long user-provided prompt). **This is a context-construction failure, downstream of
perfect retrieval** — the exact class of bug this book's Part I is built around.

---

# Part I — Context Building & Prompt Construction

## Ordering retrieved chunks — not just "however retrieval returned them"
Given `genai-engineering-masterclass` Book 1's lost-in-the-middle finding, the naive approach
(chunks in raw retrieval-score order, most relevant first, in the middle of the assembled
prompt after the system instructions and before the user question) can genuinely bury the
best chunk in the worst position. **A real, evidence-based fix:** place the **highest-scoring**
chunk **last**, immediately before the user's question — the position shown to receive the
strongest attention — rather than first, where it's furthest from the actual question being
asked.

## Deduplication across chunks
Multiple retrieved chunks (especially after Book 2's query expansion) can contain genuinely
overlapping content — repeating the same fact across three chunks wastes context-window
budget without adding information, and can even skew a model toward over-weighting a
repeated fact as if multiple independent sources confirmed it, when it's actually one source
appearing three times.

## Budget allocation — the actual constraint being juggled
A context window (`genai-engineering-masterclass` Book 1, Part III) has to fit: system
instructions, retrieved chunks, conversation history (if any), and the user's actual question
— all competing for the same fixed token budget. **The practical skill:** deciding how many
retrieved chunks to actually include isn't just "as many as fit" — a hard cap (top-k, tuned
against real eval data per Part III) that leaves comfortable room for the other components,
rather than greedily filling the entire window with retrieval results and leaving no slack.

## Common mistakes
- **Chunk ordering by raw retrieval score, ignoring lost-in-the-middle positioning** — exactly
  the Production Story; the best-matching chunk deserves the position with the strongest
  attention, not just the "first" slot in an arbitrary list.
- **No deduplication across retrieved chunks**, especially after query expansion — wastes
  budget and can distort the model's implicit confidence in a fact that's really one source
  counted multiple times.
- **Greedily filling the entire context window with retrieved chunks** with no reserved
  budget for instructions/history/question — a real, common way a RAG prompt silently
  degrades in quality as retrieval returns more (not necessarily better) content.

## Mental model
**Context construction is not "concatenate the results" — it's laying out evidence on a table
for someone to read once, in the order that actually helps them reach the right conclusion,
not the order a database happened to return it in.**

## Cheat sheet
```
Highest-scoring chunk → place LAST, right before the question (strongest attention position)
Deduplicate overlapping chunks before assembly — avoid wasted budget and false-confirmation skew
Reserve explicit token budget for instructions/history/question — don't greedily fill with retrieval alone
```

## Exercise
Take five hypothetical retrieved chunks with relevance scores. Design the actual prompt
assembly order (relative to system instructions and the user's question) that best accounts
for lost-in-the-middle effects — justify the position of the top-scoring chunk specifically.

---

# Part II — Citations: Verification, Not Just Instruction

## The gap between "asked for citations" and "citations are real"
A prompt instruction ("cite your sources") is a **request**, not a **guarantee** — a model can
produce a confident-looking citation (`[Source 3]`) that doesn't actually correspond to
anything in the retrieved context, or cites a real source for a claim that source doesn't
actually support. **This is precisely the same "the tool schema is a hint, not a contract"
principle** from `genai-engineering-masterclass` Book 2 Part III, applied to citations
specifically instead of tool-call arguments.

## Real verification mechanisms, beyond the prompt instruction
- **Chunk-ID matching** — require the model to cite by a specific chunk identifier already
  present in the retrieved context (not a freeform "Source 3"), then **programmatically
  verify** every cited ID actually exists among the chunks that were retrieved for this query
  — a cheap, deterministic check that catches a fabricated citation with zero additional LLM
  calls.
- **Claim-to-source alignment** — a stronger, more expensive check: for each generated
  sentence making a factual claim, verify that claim is actually **supported by** the cited
  chunk's content (via a separate, smaller model call, or an NLI-style entailment check) —
  catches the harder case where the citation ID is real but doesn't actually support what's
  being claimed.
- **UI-level citation display** — showing the actual retrieved chunk text alongside a citation
  marker (not just a footnote number) lets a human user verify the claim themselves in
  seconds — a real, cheap mitigation that shifts some verification burden to a human already
  reading the answer anyway, without needing perfect automated verification.

## Common mistakes
- **Trusting a citation marker at face value** without any programmatic check that the cited
  ID actually exists in the retrieved set — the single most common real gap between "we do
  citations" and "our citations are trustworthy."
  citing a real, retrieved chunk that doesn't actually support the specific claim attached to it.
- **No UI-level way for a user to actually verify a citation themselves** — a citation number
  with no easy path to the actual source text puts the full verification burden back on
  automated checks alone, with no human-readable fallback.

## Mental model
**A citation from an LLM is a claim about where the claim came from — and like any other claim
this book's earlier books insist on validating, it deserves the same "verify, don't just
trust" discipline as this repo's own Zod-before-database instinct, applied to sourcing
instead of structure.**

## Cheat sheet
```
Cite by chunk ID (not freeform text) → enables cheap, deterministic programmatic verification
Chunk-ID matching → catches a FABRICATED citation. Claim-to-source alignment → catches a REAL
  citation that doesn't actually support the claim. Different checks, different failure modes caught.
Show actual retrieved text in the UI → lets a human verify in seconds, cheap and effective
```

## Exercise
Design the programmatic citation-verification step for a RAG system generating answers with
`[chunk-id]`-style citations — what would the check need to confirm, and what should happen
to the response if a citation fails verification (regenerate, strip the unverified claim,
flag it visibly)?

---

# Part III — Hallucination Reduction: The Full Toolkit, Assembled

> `AI_SYSTEMS_DEEPDIVE.md` §6.2 covers **faithfulness/groundedness as a metric** for measuring
> hallucination in evaluation. This section assembles the **full set of mitigations** across
> this entire documentation set into one coherent toolkit — none individually new, but never
> collected in one place before.

| Mitigation | Where it's covered | What it catches |
|---|---|---|
| Explicit grounding instructions | `genai-engineering-masterclass` Book 2 Part I (this repo's `SOAP_TOOL`) | Reduces the model's tendency to invent plausible-sounding ungrounded content |
| A sanctioned "I don't know" output | Same section | Removes pressure to always produce a confident-sounding answer |
| Retrieval quality itself | This series, Books 1-2 | Garbage or missing context is a root cause of hallucination — the model fills the gap itself |
| Citation requirement + verification | This book, Part II | Makes fabrication programmatically detectable, not just less likely |
| Faithfulness/groundedness scoring | `AI_SYSTEMS_DEEPDIVE.md` §6.2 | Measures hallucination rate at evaluation time, before shipping |
| A similarity threshold before answering at all | Implied by GitaBot's citation-or-refuse design (`RESUME_DEFENSE_PACK_2.md` claim 15) | Prevents answering confidently from irrelevant retrieved context when nothing relevant was actually found |

**The synthesis, worth saying in an interview:** hallucination isn't fixed by any single
technique in this table — it's reduced by **every layer** catching what the others miss,
exactly the layered-defense principle from `genai-engineering-masterclass` Book 3's guardrails
discussion, now shown concretely assembled for RAG specifically. A system with strong prompt
engineering but no retrieval-quality discipline, or strong citations but no refusal threshold,
still hallucinates in the specific gap its missing layer leaves open.

## Exercise
For a RAG system missing exactly one layer from the table above, argue which specific failure
mode would slip through uncaught — and why the other layers present wouldn't catch it either.

---

# Part IV — Production RAG Pipelines: What Changes Once It's Live for Months

## Index staleness — the problem a demo never surfaces
A RAG index built once, at launch, silently drifts out of date as source documents change,
new documents are added, and old ones become outdated or are deleted — a demo run once never
encounters this; a production system running for months guarantees it. **Real strategies:**
scheduled re-indexing (simple, has a real staleness window between runs), event-driven
re-indexing (a document change triggers immediate re-embedding of just that document — more
complex, near-zero staleness), and a hybrid (event-driven for individual document changes,
scheduled for a periodic full-consistency sweep catching anything the event system might have
missed).

## Embedding model version drift — a genuinely subtle, real production bug
If an embedding model is ever upgraded (a new version, a different provider), **old vectors in
the index were computed with the old model and are no longer comparable to queries embedded
with the new one** — cosine similarity between an old-model vector and a new-model query
vector is meaningless, even though nothing in the system throws an error; retrieval quality
just silently, mysteriously degrades. **The only correct fix:** a full re-embed and re-index
of the entire corpus on any embedding model change — never partial, never incremental, because
partial re-embedding leaves a genuinely incomparable mix of old and new vectors in the same
index with no way to distinguish them at query time.

## Real production ingestion pipeline concerns
This repo's own CampusBrain pipeline (`RESUME_DEFENSE_PACK_2.md` claim 15) already runs
ingestion as a **background** process, precisely because parsing/embedding a large document
is too slow for a request-response cycle — directly the same architectural instinct as this
repo's own transcriber job queue (`RESUME_DEFENSE_PACK.md` claim 1), applied to document
ingestion instead of audio processing. The same durability concerns apply: what happens if
ingestion crashes mid-document? Does a partially-embedded document leave incomplete, confusing
chunks in the index, or does the pipeline guarantee all-or-nothing per document (the same
transactional-completeness instinct as this repo's own cascade-delete migration,
`docs/FAILURE_SCENARIOS.md` #39)?

## Common mistakes
- **No re-indexing strategy at all** — a RAG index that's correct on day one and silently
  wrong by month three, with nothing in the system signaling the drift.
- **Partial re-embedding after an embedding model upgrade** — the single most dangerous
  mistake in this entire book, because it fails silently: no error, just steadily degrading
  and confusing retrieval quality as the old/new vector mix grows.
- **No all-or-nothing guarantee on document ingestion** — a crash mid-ingestion leaving a
  partially-chunked, partially-embedded document permanently corrupting a slice of the index
  until someone notices and manually re-ingests it.

## Mental model
**A RAG index is a cache of understanding about a corpus, not a permanent fact — like any
cache, it can go stale, and unlike most caches, staleness here doesn't throw an error, it just
quietly degrades answer quality until someone notices something feels subtly wrong.**

## Cheat sheet
```
Index staleness → scheduled, event-driven, or hybrid re-indexing — a demo never reveals this, production always does
Embedding model change → full re-embed and re-index, ALWAYS. Partial re-embedding is silently, dangerously wrong.
Ingestion should be background (like this repo's own job queue) and all-or-nothing per document
```

## Exercises
1. Design a re-indexing strategy for a RAG system with 10,000 documents, where roughly 50
   documents change per day — justify scheduled vs. event-driven vs. hybrid for this specific
   update rate.
2. Write the incident response plan (per `PRODUCTION_OPERATIONS_MASTERY.md`'s framework) for
   discovering, three weeks after an embedding model upgrade, that only 60% of the corpus was
   actually re-embedded — what's the detection signal, the mitigation, and the actual fix?

---

# Series Complete
- Book 1 — Document Processing & Ingestion
- Book 2 — Vector Databases & Retrieval Quality
- **Book 3 (this book)** — Generation, Citations & Production
