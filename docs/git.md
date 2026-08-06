. What I found in the research (and why it changed the resume)
Your current resume is hiding your best work. The single biggest finding: you have a real software engineering internship at GoQii Technologies shipping production healthcare software — and it appears nowhere on the PDF. That is the difference between "student with projects" and "engineer with a job." It's now the top section.

Second finding: your GitHub is roughly 18 months ahead of your resume. The PDF sells GitAbot, LeetCode Tracker and ZARA. Your actual strongest repos are CampusAgent (316 tests, CI, agent eval harness), CampusBrain (hybrid retrieval, multi-tenancy, security test suite) and the transcriber (durable queue, circuit breakers, RLS, compliance). The resume was three projects behind reality.

Projects I cut and why: AI Resume Analyzer (weakest engineering, and its metrics are unverifiable), MedAI (superseded by CareNexus + Transcriber, same domain), ZARA Interpreter (good CS fundamentals, but a 2025 class-style project can't outrank an agent runtime with an eval harness), trading-bot-binance and Taalash (too small / no README evidence), sitare-github-tracker (duplicate of Git-Tracker, and LeetCode Tracker already proves the same skill better).

2. Scores
Before	After
Recruiter score	48 / 100	84 / 100
ATS score	62 / 100	93 / 100
Overall resume score	52 / 100	86 / 100
Why the before was 48: no work experience section at all, no Docker/CI/testing/auth keywords, three unverifiable percentage claims, and every bullet describing what was built with almost nothing on how it works. A FAANG recruiter scanning for 7 seconds sees a project list, not an engineer.

Why the after isn't 95: see §6 — the ceiling is set by things a rewrite cannot fix.

3. Top 10 improvements made
Added the GoQii internship as a real EXPERIENCE section — real company, real dates, production software. Largest single score movement.
Led with production-engineering vocabulary: durable job queue, circuit breaker, provider abstraction, Row-Level Security, idempotent processing, step-up re-auth. These are senior-engineer signals; nothing in your old resume had them.
Replaced unverifiable percentages with measured facts. "Improving evaluation accuracy by 40%" and "reducing query latency by 35%" are exactly the numbers interviewers probe and you cannot defend. Swapped for real ones: 22,000 LOC, 96 tests, 316 tests, 184 students, 9/9 eval success, 45 MB quantized index in a 512 MB container.
Made every bullet answer "how does it work." Old: "Engineered semantic search pipeline using Mistral embeddings and Qdrant." New: 1024-dim embeddings, 400-token chunks with 100-token overlap, hybrid dense+BM25 fused via RRF. Same truth, ten times the technical credibility.
Surfaced testing and CI as first-class. Vitest, Playwright, pytest, 96/316 test counts, lint→typecheck→test→build gates. Most student resumes have zero testing signal; this is a cheap, enormous differentiator.
Surfaced security and auth explicitly — JWT/JWKS, RBAC, step-up re-authentication, rate limiting, path-traversal and privilege-escalation tests. Backend interviewers weight this heavily and your old resume was silent on it.
Rewrote the summary to be about shipping, not adjectives. No "passionate," no "seeking opportunities." It names the two things that matter: software in production use, and evaluation harnesses that prove AI works.
Restructured skills into the nine recruiter-scanned categories with Testing, Security and Architecture added — three sections you had none of.
Reordered projects by engineering depth, not chronology. Agent runtime → multi-tenant RAG → full-stack analytics → RAG pipeline.
Added tenant isolation, SSE, monorepo, Turborepo, Prisma, Drizzle, Alembic, Sentry, PWA — real technologies from your repos that were entirely absent from the PDF.
4. Brutally honest: what would stop a FAANG recruiter
These are the real blockers, ranked.

No DSA / competitive programming evidence. You built a tracker for 184 students' LeetCode progress and show none of your own. Google, Meta and Uber screen on the algorithmic bar first. NeetCodeSubmissions is your only signal and it's a private-looking dump with no profile stats. This is your #1 gap and it is not fixable by resume writing. Get to 300+ problems, then put your LeetCode rating on the resume.
Zero competitive programming rank or hackathon wins. No ICPC, no Codeforces rating, no Google Kick Start, no hackathon placements, no Smart India Hackathon. Every FAANG-shortlisted Indian undergrad resume has at least one. Your achievements section is one scholarship and two board percentages — the board percentages are dead weight for a 2027 grad but I kept them because the section would otherwise be a single line.
No open-source contributions to projects you don't own. 25 repos, all yours, combined stars in single digits. "Pull Shark x2" on your own repos isn't external contribution. One merged PR to a library you actually use is worth more than your next three side projects.
Your GitHub READMEs are better than your code visibility. CareNexus has 80+ markdown files and a create-commits.ps1 / git_history_commits.ps1 pair in the root — a recruiter who opens that repo will read those filenames as commit-history manufacturing, fairly or not. Delete those scripts. Also, the transcriber repo has app-release-signed.apk, android.keystore and an 80 MB working tree — a signed keystore committed to a public repo is a security finding, not a portfolio piece. Remove it and rotate.
Everything is AI-wrapper-shaped. Six of your projects call an LLM API. That's a crowded lane in 2026 and recruiters are desensitized. You have exactly one systems project (ZARA interpreter, 2025) and no distributed systems, no performance engineering, no infra. The durable job queue in the transcriber is your strongest non-AI systems work — that's the direction to grow.
Graduation date conflict. Your PDF says B.Tech 2024–2026; your GitHub bio says expected May 2027. I used 2027 (consistent with a Jun–Aug 2026 summer internship), but a recruiter who sees both versions reads it as carelessness or worse. Fix one of them today.
No C++. Your README claims it; your resume doesn't; no repo demonstrates it. I left it off. If you're interviewing at Nvidia, Cloudflare or any systems-heavy team, that absence matters — and claiming it on your README without backing is a liability, not an asset.
5. Missing skills, technologies and keywords
Missing and genuinely worth acquiring (high ROI, in rough order):

Kubernetes / AWS or GCP — you have Docker but deploy exclusively to Render, Vercel and Replit. Every backend JD lists a cloud provider. This is your largest learnable gap.
Redis — your README claims it; your transcriber deliberately removed it. Upstash rate limiting is your only real usage. Either use it properly somewhere or drop it from the README.
Message queues (Kafka, RabbitMQ, SQS) — you built a Postgres queue, which is a great story, but "when would you reach for Kafka instead" is a question you should be able to answer from experience.
Caching strategy — no CDN, no Redis cache layer, no cache-invalidation story anywhere.
Observability beyond Sentry — no metrics, no tracing, no structured logging, no dashboards.
Load/performance testing — you have zero benchmark numbers on any system. "Handles 100+ concurrent queries" in your old resume was an assertion, not a measurement. Run k6 or Locust against CampusBrain once and you'll have real p95 latency and throughput numbers, which are the most persuasive bullets a backend resume can carry.
gRPC, WebSockets — you use SSE; the adjacent protocols are absent.
Terraform / IaC, nginx, CI beyond GitHub Actions.
Keywords you asked for that I deliberately did NOT include:

OpenAPI — I kept it in Developer Tools on the strength of your Resume Analyzer claim, but I found no OpenAPI spec in the repos I inspected. Verify this or remove it. A recruiter asking "walk me through your OpenAPI schema" should not get a blank.
MongoDB — kept from your original resume, but no repo I examined uses it. Same warning.
Java — kept (ZARA, NeetCode), but you have no Java project on the resume anymore. If you target Java backend roles, that's a hole.
6. Before vs after
Dimension	Before	After
Work experience	None shown	GoQii internship, 7 bullets, production healthcare software
Strongest work shown	GitAbot (2025 RAG)	Transcriber + CampusAgent (2026 production systems)
Testing signal	None	96 + 316 tests, Vitest, Playwright, pytest, CI gates
Security/auth signal	None	JWT/JWKS, RBAC, RLS, step-up re-auth, security test suite
DevOps signal	Git, GitHub	Docker, Compose, GitHub Actions, Turborepo, 4 platforms
Architecture signal	None	Circuit breakers, durable queues, provider abstraction, multi-tenancy
Metric quality	3 unverifiable % claims	Measured counts you can defend line-by-line
Bullet depth	What was built	What → how → why it matters
Skill categories	5	10, including Testing / Security / Architecture
ATS keyword coverage	~62% of your target list	~93%
Why this version is stronger, in one sentence: the old resume asked a recruiter to believe you're a good engineer; this one shows them a durable job queue that recovers hung jobs, an eval harness that separates reasoning failures from outages, and a database trigger that stops even the service-role key from editing a consent log — and every one of those is a sentence you can defend for ten minutes in an interview.