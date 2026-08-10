# RAG Engineering Masterclass
## Book 1 — Document Processing & Ingestion: Parsing, OCR, Before Chunking Even Starts

**Cross-reference:** chunking strategy itself is fully covered in `AI_SYSTEMS_DEEPDIVE.md`
§6.1 — 400-token/100-overlap, semantic vs structural strategies. **This book is everything
that has to happen before a document is even chunkable text at all** — a completely separate,
and often harder, problem than chunking a clean text string.

---

## Production Story
A RAG system's retrieval quality mysteriously craters for exactly one uploaded PDF. Every
other document works fine. The chunking config didn't change, the embedding model didn't
change — but this particular PDF was a **scanned image of a document, not real text**, and
the naive PDF parser extracted zero characters from it, silently. The system indexed an empty
chunk, retrieval for that document returns nothing useful, and nobody notices until a user
asks a question the document should have answered. **This is a document-processing failure,
not a retrieval failure** — and it happens *before* any of AI_SYSTEMS_DEEPDIVE.md's retrieval
mechanics even get a chance to run.

## The Business Problem
Real user-uploaded documents are messy: scanned contracts, PowerPoint decks with information
trapped in speaker notes, spreadsheets where the actual meaning lives in cell relationships a
naive text dump destroys, PDFs with multi-column layouts that a linear text extractor
reads in the wrong order. Every format this book covers has a way to silently produce garbage
input to an otherwise-perfect chunking and retrieval pipeline — and a garbage-in RAG system
fails in a way that looks, from the outside, exactly like a retrieval bug.

---

# Part I — Document Processing by Format

## PDF — the hardest common format, for a specific reason
A PDF is a **rendering format**, not a text format — it specifies where glyphs are drawn on a
page, not the semantic reading order of the text. Two real extraction approaches:
- **Text-layer extraction** (PyPDF2, pdfplumber, pdf.js) — reads the embedded text layer
  directly, fast, but **multi-column layouts extract in the wrong reading order** unless the
  tool is layout-aware (some tools reconstruct column order from glyph position; naive ones
  read left-to-right across the whole page width, interleaving two columns' text incoherently)
- **Layout-aware extraction** (tools that analyze glyph bounding boxes to reconstruct reading
  order and detect tables/headers) — slower, meaningfully more correct on real-world multi-
  column documents

**The scanned-PDF trap from the Production Story:** a PDF with **no embedded text layer at
all** (a scanned image saved as a PDF) returns **zero characters** from a text-layer extractor
— not an error, just silently empty output. **The only fix is OCR** (Part II) — this single
fact is why any real document-ingestion pipeline needs to detect "did text extraction actually
return anything meaningful" and route empty/near-empty results to an OCR fallback, rather than
trusting extraction succeeded just because it didn't throw.

## DOCX, PPTX — structured XML under the hood
Both are, literally, ZIP archives of XML files — a DOCX's actual text lives in
`word/document.xml`; a PPTX's per-slide text lives in `ppt/slides/slideN.xml`. **The real
extraction skill for PPTX specifically:** presentation text is often sparse on-slide (a title,
a few bullet points) with the substantive content in **speaker notes**
(`ppt/notesSlides/notesSlideN.xml`) — a naive extractor pulling only visible slide text can
miss the majority of a deck's actual informational content.

## XLSX — where naive extraction destroys meaning
Dumping a spreadsheet's cells as flat text (`A1: Revenue, B1: 50000, A2: Region, B2: North`)
loses the actual **relational** meaning a human reader gets instantly from the grid layout —
which row/column headers apply to which values. Better extraction reconstructs this
relationship explicitly (`"Revenue for Region North: 50000"`) — a real, non-trivial
transformation, not a mechanical cell-by-cell dump, and the single biggest quality lever for
making spreadsheet content actually retrievable and answerable.

## Common mistakes
- **Trusting that "extraction didn't error" means "extraction succeeded meaningfully"** — a
  scanned PDF, a password-protected file, or a corrupted upload can all return empty or
  near-empty text with no thrown error, silently poisoning the index with an unusable chunk.
- **Dumping XLSX cells as flat, ungrounded text** — destroys the row/column relationship that
  gave the data its actual meaning.
- **Missing PPTX speaker notes** — extracting only visible slide text when the real content
  density is often in the notes.

## Mental model
**A document format is a container describing how to DISPLAY content to a human, not how to
extract its MEANING for a machine.** Every format in this section requires actively
reconstructing meaning the format itself doesn't hand you for free — reading order from glyph
position, relational structure from grid position, substantive content from a secondary
speaker-notes layer nobody thought to check.

## Cheat sheet
```
PDF → rendering format, not text format. Multi-column layouts need layout-aware extraction.
Scanned PDF → zero text extracted, NO error thrown. Detect empty output, route to OCR.
DOCX/PPTX → ZIP archives of XML. PPTX's real content is often in speaker notes, not slide text.
XLSX → flat cell dump destroys relational meaning. Reconstruct row/column relationships explicitly.
```

## Exercises
1. Extract text from a real multi-column PDF (a two-column academic paper, if you have one)
   using a naive, non-layout-aware tool. Confirm the reading order is scrambled where columns
   interleave.
2. Design the "is this extraction actually usable" check a production ingestion pipeline
   would run immediately after PDF text extraction — what threshold or heuristic would flag
   the Production Story's scanned-PDF case for OCR fallback?

---

# Part II — OCR: When There's No Text Layer At All

## What OCR actually does, and its two real failure axes
Optical Character Recognition converts an **image** of text into actual machine-readable
characters — necessary for scanned documents, photographed whiteboards, or images embedded in
a document. Two independent things can go wrong: **recognition accuracy** (is a character
correctly identified — a blurry scan, an unusual font, or handwriting all degrade this) and
**layout reconstruction** (even with perfect character recognition, does the output preserve
meaningful reading order — a scanned two-column page has the *same* column-ordering challenge
as Part I's digital-PDF case, now compounded by recognition uncertainty).

## Tesseract vs. cloud OCR — a real, practical tradeoff
- **Tesseract** (open-source, self-hosted) — free, runs locally, no data leaves your
  infrastructure (a real consideration for sensitive documents — directly relevant to this
  repo's own healthcare-data handling instincts). Accuracy is meaningfully lower than modern
  cloud alternatives, especially on noisy scans, handwriting, or non-Latin scripts.
- **Cloud OCR** (Google Vision, AWS Textract, Azure Document Intelligence) — materially higher
  accuracy, often includes layout/table detection built in, at the cost of per-page pricing
  and sending document content to a third party — a real compliance question for regulated
  data, not just a cost line item.

## Table extraction — a distinct, harder problem than plain OCR
Recognizing that a region of a scanned page **is** a table, and correctly reconstructing its
row/column structure from visual grid lines (or their absence, in a borderless table), is a
meaningfully harder problem than recognizing prose text — most production OCR pipelines use a
**dedicated table-detection model** as a separate stage, not the same text-recognition path,
specifically because table structure needs geometric reasoning plain text doesn't.

## Common mistakes
- **Running plain OCR on a table and getting a flat, unstructured text dump** — reproduces
  Part I's spreadsheet-flattening problem, just arriving via a scanned image instead of a
  native XLSX file, with the identical fix (a dedicated structure-reconstruction step).
- **Sending regulated/sensitive documents to a cloud OCR API without checking data-handling
  terms** — a real compliance risk for exactly the kind of clinical/regulated content this
  repo's own domain deals in.
- **Trusting OCR output at face value with no confidence signal** — most OCR engines return a
  per-character or per-word confidence score; discarding it means you can't distinguish a
  clean extraction from a garbled one downstream, where the failure becomes much harder to
  trace back to its actual source.

## Mental model
**OCR is translation, not photography — it's actively guessing at characters from pixels, not
mechanically copying them, which is exactly why it has a real, measurable error rate that
plain digital text extraction never has to contend with.**

## Cheat sheet
```
Tesseract → free, self-hosted, no data leaves your infra, meaningfully lower accuracy
Cloud OCR (Vision/Textract/Document Intelligence) → higher accuracy, real per-page cost, third-party data exposure
Table extraction → a SEPARATE, harder problem than plain text OCR — needs geometric structure detection
Use OCR confidence scores → don't trust extraction output at face value with no reliability signal
```

## Exercises
1. Run any scanned document (a photo of a printed page) through Tesseract. Note the accuracy
   on a clean, well-lit scan vs. a deliberately blurry or skewed photo of the same page.
2. For this repo's own healthcare-data compliance posture (DPDP, per `docs/compliance/`),
   argue whether Tesseract or a cloud OCR provider would be the more defensible default choice
   for processing scanned patient documents, and why.

---

# Part III — The Bridge to Chunking (Do Not Repeat This — Go Read It)

Once text is reliably extracted — this book's entire job — chunking strategy, overlap sizing,
and structural vs. semantic splitting are covered in full, with real numbers from this repo's
own GitaBot (400-token chunks, 100-token overlap) in `AI_SYSTEMS_DEEPDIVE.md` §6.1. **The one
connection worth stating here, not there:** a chunking strategy tuned for clean digital text
may need real adjustment for OCR-derived text — OCR errors (a misrecognized character mid-word)
can break naive token-boundary chunking in ways clean text never would, a genuine, practical
reason a production pipeline should chunk OCR-derived and native-text documents with awareness
of which source they came from.

## Exercise
Explain, concretely, why a chunk boundary landing mid-sentence is a bigger quality problem for
OCR-derived text (where a misrecognized word already introduces some noise) than for clean,
digitally-extracted text — and what that implies about being more conservative with OCR-source
chunk overlap.

---

# Series Roadmap
- **Book 1 (this book)** — Document Processing & Ingestion
- **Book 2** — Vector Databases & Retrieval Quality
- **Book 3** — Generation, Citations & Production
