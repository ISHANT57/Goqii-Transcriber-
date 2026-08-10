# RAG Engineering Masterclass

**The heaviest overlap of any volume in this documentation set — read this before the books.**
`interview-material/AI_SYSTEMS_DEEPDIVE.md` §6.1-6.2 is already an exhaustive, code-grounded
treatment of **chunking** (400-token/100-overlap, semantic/structural/sentence-window
strategies), **embeddings** (BGE-M3, Mistral, dimensionality), **ANN indexes** (Flat vs IVF vs
HNSW, quantization tradeoffs), **hybrid search + RRF** (why rank fusion beats score
normalization, the exact formula), **reranking** (cross-encoders, why GitaBot excludes it),
and **evaluation** (recall@k, MRR, NDCG, faithfulness, the honest LLM-as-judge critique) — all
grounded in real CampusBrain and GitaBot code. `genai-engineering-masterclass` Book 3 Part I
already covers RAG as a decision framework against fine-tuning and long-context.

**This series does not re-teach any of that.** Every book below opens by naming exactly which
section to read instead, and spends its own pages on what's genuinely uncovered: parsing
documents *before* they're chunkable, OCR, vector databases as deployed systems (not just
their indexing algorithms), how retrieved chunks actually become a prompt, citation
verification, and the operational reality of a RAG index once it's live in production.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Document Processing & Ingestion](BOOK_1_DOCUMENT_PROCESSING_AND_INGESTION.md) | PDF/DOCX/PPTX/XLSX parsing, the scanned-PDF silent-failure trap, OCR, table extraction | ~185 lines |
| [Book 2 — Vector Databases & Retrieval Quality](BOOK_2_VECTOR_DATABASES_AND_RETRIEVAL_QUALITY.md) | Qdrant/Pinecone/Weaviate/pgvector as systems (not algorithms), query expansion/HyDE, a 5-step retrieval-debugging framework | ~213 lines |
| [Book 3 — Generation, Citations & Production](BOOK_3_GENERATION_CITATIONS_AND_PRODUCTION.md) | Context assembly ordering, citation verification (not just instruction), hallucination reduction as an assembled toolkit, index staleness and embedding-version drift | ~234 lines |

**Series complete.**
