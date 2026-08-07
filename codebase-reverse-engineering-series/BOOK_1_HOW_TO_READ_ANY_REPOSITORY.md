# Codebase Reverse Engineering Series
## Book 1 — How to Read Any Repository

**Who this is for:** you, about to be handed a repository you didn't write — a new job, an
open-source contribution, a take-home, or an interviewer's "walk me through this codebase."
The skill this book teaches is orthogonal to how well you *write* code — plenty of strong
coders freeze in front of an unfamiliar 200-file repo because nobody ever taught this as an
explicit skill. It's learnable, and it's a checklist, not talent.

**How this book uses your own repo:** most "real production examples" below are pulled from
`gooqi-medical-transcriber` — the repo this entire prep series lives in — with real file paths
and real quotes, not invented ones. One section (Debugging Startup Failures) is built from an
actual multi-hour debugging session that happened *in this exact repo*, chasing a broken
Android build through five distinct failures. That's not a hypothetical — it's what this
actually looks like when it's hard.

**How to use this book:** read topic 0 once — it's the spine everything else hangs off. Then
work the rest in order on a real repository (this one, or any other) rather than reading them
as abstract advice. Do the exercises; they're where the skill actually forms.

---

# 0. The Repository Investigation Workflow

## Why it exists
Without a deliberate order, people either dive into random files (slow, no mental model
forms) or read the README and assume they understand the system (fast, wrong). Senior
engineers follow roughly the same sequence every time, because it builds understanding in
**dependency order** — each step only makes sense once the previous one is done.

## The sequence, and why this order
```
1. README + docs           → what is this, and why does it exist
2. Folder structure         → what are the major pieces, at a glance
3. Tech stack identification → what languages/frameworks am I about to read
4. Entry point discovery     → where does execution actually begin
5. Dependency analysis       → what does this lean on, and how much of it is "this repo"
6. Configuration files       → what varies between environments
7. Scripts analysis          → what commands actually run this thing
8. Build process              → how source becomes something runnable
9. Run process                 → how it actually starts and serves traffic
10. File-by-file (targeted)     → now, and only now, read specific files — you know where to look
```
**The rule that makes this fast:** steps 1-6 cost almost nothing (minutes) and they tell you
*where* step 10's expensive reading time should go. Skipping straight to step 10 without steps
1-6 is the single biggest time-waster in unfamiliar-codebase work — you end up reading files
that don't matter as carefully as files that do, because you have no way yet to tell them apart.

## How to identify where you are in the sequence
If you can't yet answer "what does this repo do, in one sentence" — you're still on step 1.
If you can't name the 3-4 major top-level directories and what each roughly holds — step 2.
If you don't know if this is one deployable or several — you haven't finished step 2 either.

## Common mistakes
- **Cloning and immediately running `npm install` / opening the biggest file.** You have zero
  context to interpret what you're looking at yet.
- **Reading linearly, file by file, alphabetically.** Wastes time on files that turn out to be
  generated, vendored, or dead code — which step 1-6 would have told you to skip.
- **Trying to hold the whole system in your head at once.** You don't need to — you need a map
  good enough to know where to look next, refined as you go.

## Mental model
**You're not reading a book front to back — you're exploring a building you need to work in.**
First you find the entrance and check the directory board (README, folder structure). Then
you learn which floor has what (tech stack, entry point). Only then do you walk into specific
rooms (file-by-file), and only the rooms relevant to what you're actually trying to do.

## Cheat sheet
```
git clone <repo> && cd <repo>
cat README.md                    # step 1
ls -la                            # step 2 (note the hidden files too)
find . -maxdepth 2 -type d | grep -v node_modules   # step 2, deeper
cat package.json (or requirements.txt / go.mod / Cargo.toml)   # step 3
grep -r "app.listen\|if __name__" --include=*.{js,ts,py} -l | head   # step 4, rough pass
```

## Exercises
1. Pick any public GitHub repo you've never opened. Spend exactly 10 minutes on steps 1-6
   only — no reading implementation files. Write one paragraph describing what it does, what
   it's built with, and where you'd start reading. Then check yourself against the README.
2. Do the same for `gooqi-medical-transcriber` (this repo) — even though you already know it,
   do it cold, as if you didn't, and time yourself. Compare your 10-minute map against the
   real structure below in topic 9.

---

# 1. README Analysis

## Why it exists
A README is the maintainer's answer to "if I only get 200 words, what does a stranger need to
know." A *good* README is a compressed map of the whole system's intent — what problem it
solves, how it's shaped, and how to get it running. A missing or stale README is itself a
signal (see Common Mistakes).

## How to identify it
`README.md` at the repo root, almost always. Monorepos often have a second, more specific
README per package (`apps/web/README.md`). Check both — the root one gives intent, the nested
one gives package-specific mechanics.

## Real production example
This repo's [README.md](../README.md) opens with exactly the compressed-intent pattern:
> *"Clinical AI tool that records doctor–patient consultations, transcribes them with speaker
> labels (Indian English / Hindi / Hinglish), and generates structured SOAP notes +
> prescriptions for doctor review and sign-off."*
One sentence, and you already know: the domain (healthcare), the core pipeline (audio → text →
structured note), and a genuinely non-obvious constraint (multilingual, code-switched speech)
that will shape everything downstream in the ASR layer. **A good README earns its first
sentence like this — if it doesn't, that's worth noting as friction, not a personal failing on
your part for not immediately understanding the system.**

It then immediately points elsewhere: *"See `PRD.md` for the full spec, and `docs/` for the
complete engineering knowledge base... see `docs/MASTER_INDEX.md`."* — a README doesn't have
to contain everything; a **good** one tells you where the rest lives, rather than either
omitting it or dumping everything into one 3,000-line file.

## Common mistakes
- **Trusting a README's "how to run this" section blindly on an old or under-maintained repo.**
  READMEs rot — commands drift out of sync with `package.json` scripts as the project evolves,
  because updating a README isn't enforced by CI the way a broken build is.
- **Skipping the README because "I'll just read the code."** You'll rediscover, slowly and
  the hard way, things the maintainer would have told you in one sentence — like *why* worker/
  is empty in this repo (see topic 3) rather than concluding it's broken.
- **Not checking for a `docs/` folder or a linked wiki.** Many repos deliberately keep the
  README thin and push depth elsewhere — missing that means missing most of the actual
  documentation.

## Mental model
**The README is the trailer, not the movie.** It should tell you enough to decide where to
look next and set correct expectations — not substitute for reading the code you're about to
change. Trust it for *intent*, verify anything load-bearing (exact run commands, versions)
against the actual config files.

## Cheat sheet
- [ ] One-sentence summary — can you write it after reading?
- [ ] What's explicitly out of scope / not yet built?
- [ ] Links to further docs — did you follow them?
- [ ] "How to run" section — does it match `package.json`/`Makefile`/`Dockerfile` reality?
- [ ] Badges (CI status, coverage, license) — quick trust signals, worth a glance

## Exercises
1. Read this repo's `README.md` fully, then write your own one-sentence summary before
   reading the one quoted above. Compare.
2. Find a popular open-source repo (react, express, fastapi — anything). Read only its README.
   List three things you now know you *don't* know, and where the README pointed you to find
   out (docs site, CONTRIBUTING.md, wiki).

---

# 2. File-by-File Investigation

## Why it exists
Once the map from steps 1-6 exists, you need a *disciplined* way to actually read
implementation — not randomly, not exhaustively, but in an order that builds understanding
incrementally, each file making more sense because of what you read just before it.

## How to identify what to read, and in what order
Follow **execution flow**, not folder order: start at the entry point (topic 4), then follow
the first real request/command through the system, one hop at a time — the router that
receives it, the handler that processes it, the data layer it touches. Stop reading a file in
depth once you understand *what it's for*; you don't need every line on a first pass.

## Real production example
Reading `gooqi-medical-transcriber`'s request-handling flow in execution order, not folder
order:
```
apps/api/src/index.ts                → app boots, routes mounted, /health and /ready defined
  → apps/api/src/middleware/requestContext.ts   → correlation ID attached first, per request
  → apps/api/src/routes/sessions.ts             → the actual route handlers
    → apps/api/src/lib/jobs.ts                  → durable queue, claimed and processed async
      → packages/shared/src/asr/factory.ts      → which ASR vendor actually runs
```
Reading in *this* order — the order a real request actually flows — means each file's purpose
is already half-explained by the file before it. Reading `factory.ts` cold, with no context,
tells you far less than reading it right after seeing `jobs.ts` call it.

## Common mistakes
- **Reading every file at the same depth.** A three-line re-export file and a 300-line route
  handler don't deserve equal attention on a first pass.
- **Getting lost following every import transitively, forever.** Set a depth limit for a first
  pass — "I'll follow this two hops deep, then move on" — and come back deeper only for the
  files that turn out to matter for your actual task.
- **Reading test files last, or not at all.** Tests are frequently the *clearest* explanation
  of intended behavior in the whole repo — a test file often answers "what is this supposed to
  do" faster than the implementation itself.

## Mental model
**You're debugging a system you've never seen, before anything is actually broken.** The
technique is identical to tracing a bug: pick one concrete scenario (one request, one command),
and follow it, one function call at a time, resisting the urge to branch off into everything
adjacent.

## Cheat sheet
- [ ] Pick ONE concrete scenario before you start (e.g., "a user submits a form")
- [ ] Start at the entry point, not a random file
- [ ] Follow calls, not folders
- [ ] Note anything you skipped that you'll need to come back to
- [ ] Stop once you can explain the flow out loud, in order, without looking

## Exercises
1. In this repo, trace exactly what happens from `POST /sessions/:id/chunks`
   ([apps/api/src/routes/sessions.ts](../apps/api/src/routes/sessions.ts)) to the row landing
   in the `audio_chunks` table. Write the call chain as a numbered list, file by file.
2. Pick any repo you don't know. Find ONE route/command/function you can name in one sentence
   ("handles login"). Trace it exactly as above, 15 minutes max, and write the chain.

---

# 3. Hidden Important Files

## Why they exist
Dotfiles and root-level config exist because tooling (git, CI, package managers, editors,
build systems) all need machine-readable configuration that isn't meant for a human to read
top-to-bottom like the README — but it often tells you more about how a project *actually*
operates day to day than the README does, because it can't drift out of sync the way prose
can (a broken `.github/workflows/ci.yml` fails loudly; a stale README paragraph fails silently).

## How to identify them
```bash
ls -la          # anything starting with "." that `ls` alone hides
find . -maxdepth 1 -name ".*"
```
The ones worth checking on almost every repo: `.github/workflows/`, `.env.example`,
`.gitignore`, `.nvmrc`/`.node-version`, `.npmrc`/`.yarnrc`, `CODEOWNERS`, and any
tool-specific ignore file (`.dockerignore`, `.easignore`, `.eslintignore`).

## Real production examples — including one from this exact session

**`.env.example`** ([this repo](../.env.example)) documents a genuinely non-obvious runtime
decision inline:
> *"JWT secret — ONLY needed if your project still signs tokens with the legacy symmetric
> HS256 key. Projects using asymmetric signing keys (ES256/RS256, the current Supabase
> default) are verified locally via the public JWKS endpoint and need NO secret."*
Nobody would guess this from the code alone without reading the auth middleware carefully — the
`.env.example` comment saves that entire investigation.

**`turbo.json`**'s `globalEnv` array lists every environment variable that affects the
monorepo's build cache — `GEMINI_API_KEY`, `ASR_PROVIDER`, `SUPABASE_SERVICE_ROLE_KEY`, and
more. This tells you, without reading a line of application code, exactly which external
services this system depends on.

**`.easignore` — a real trap this project hit, twice.** During this repo's actual Android
build work, `.gitignore` used a bare `android/` pattern intended for the repo root's old TWA
build — but that pattern matches at **every depth**, so it silently excluded
`mobile/modules/mic-service/android/` too, meaning a custom native Kotlin module was pushed to
GitHub *without its own source code*, for real, across multiple commits, before anyone
noticed. The exact same class of bug hit `.easignore` shortly after. **This is precisely why
hidden config files deserve real reading, not a skim** — an unanchored pattern in a file
almost nobody opens caused a genuinely broken repository state that looked fine from every
normal vantage point (the code was right there locally; only the *push* was silently wrong).

## Common mistakes
- **Assuming `.gitignore` entries are anchored to the root.** A bare `dist/` or `build/`
  matches that folder name **anywhere** in the tree, not just at the top level — exactly the
  bug above. Anchor with a leading `/` (`/dist/`) when you mean only the root.
- **Never reading `.github/workflows/*.yml`.** This is frequently the most accurate, most
  current documentation of "how this project is actually built, tested, and deployed" in the
  entire repo — it can't lie the way a README can, because CI runs it for real, constantly.
- **Ignoring `CODEOWNERS`.** When present, it tells you exactly who to ask about a given part
  of the codebase — a massive shortcut over guessing from git blame.

## Mental model
**Hidden files are the building's wiring, not its furniture.** You don't see them on a casual
walkthrough, but they're what actually make the lights turn on — and a fault in the wiring
(an unanchored ignore pattern) can silently break things the visible parts of the building
give no sign of.

## Cheat sheet
```
ls -la
cat .github/workflows/*.yml        # the most-honest documentation in most repos
cat .env.example                   # what config surfaces exist, and often WHY
cat .gitignore .dockerignore 2>/dev/null   # look for unanchored bare-word patterns
find . -maxdepth 1 -name ".*rc" -o -name ".*.json" | grep -v node_modules
```

## Exercises
1. Read this repo's `.github/workflows/ci.yml` fully. Write the exact step order and, for
   each step, one sentence on *why* it's in that position (see
   `GIT_DOCKER_DEVOPS.md` in `interview-material/` if you want to check your reasoning).
2. In any repo with a `.gitignore`, find every unanchored pattern (no leading `/`, no `**/`
   prefix) and ask: could this plausibly match a directory deeper in the tree that shouldn't
   be excluded? You may find a real bug.

---

# 4. Entry Point Discovery

## Why it exists
Every runnable program has exactly one (or a small, countable number of) places execution
*starts*. Finding it is the single highest-leverage thing you can do early — everything else
in the system exists to be reached, directly or indirectly, from there.

## How to identify it
| Signal | Where to look |
|---|---|
| `package.json` `"main"` field | Node.js — the module Node loads when the package is required |
| `package.json` `scripts.start`/`dev` | What actually gets *run*, which may differ from `main` |
| `if __name__ == "__main__":` | Python — the script-execution entry point |
| `func main()` | Go |
| A `Dockerfile`'s `CMD`/`ENTRYPOINT` | What the container actually runs in production |
| `app.listen(...)` / `uvicorn.run(...)` | Where an HTTP server actually starts accepting traffic |

**In a monorepo, there is no single entry point — there's one per deployable.** Find each
app's own entry, not one for the whole repo.

## Real production example
This repo has **three real entry points**, one per deployable, findable in seconds once you
know the pattern:
- **API**: [apps/api/src/index.ts](../apps/api/src/index.ts) — `import "./lib/env.js"` first
  (a deliberate ordering comment: *"must be first — loads .env before any env reads"*), then
  config validation, then `app.listen(...)`.
- **Web**: no single file — Next.js's App Router entry is *structural*:
  `apps/web/src/app/layout.tsx` is the root layout every page shares, and each
  `apps/web/src/app/**/page.tsx` is itself an entry point for that route.
- **Mobile**: [mobile/index.js](../mobile/index.js) — five lines, calls
  `registerRootComponent(App)`, the Expo/React Native convention.

**A repo can have an entry point that looks like the "obvious" one and isn't.**
`apps/worker/` in this repo's folder structure *looks* like it should hold a background worker
entry point — the README explicitly clarifies it doesn't: *"Empty — legacy from an earlier
BullMQ/Redis architecture, migrated away from. Do not add code here."* Trusting the folder
name over the actual README/code would send you looking in exactly the wrong place.

## Common mistakes
- **Assuming `index.js`/`main.py`/`app.py` by naming convention alone**, without checking
  `package.json`/config for what's actually invoked. The convention is common, not universal.
- **In a monorepo, looking for one entry point for the whole repo.** There usually isn't one —
  there's one per app/service, and conflating them produces a wrong mental model of the whole
  system's shape.
- **Missing that some "entry points" are structural, not a single file** (Next.js App Router,
  most modern frontend frameworks) — the router *is* the entry mechanism, distributed across
  many files by convention rather than centralized in one.

## Mental model
**The entry point is the building's front door — everything else is reached by walking
further in from there.** If you can't find the front door, you don't yet know how anything
in the building connects; once you have it, every other file's purpose becomes "how does this
get reached from the door."

## Cheat sheet
```bash
cat package.json | grep -E '"main"|"start"|"dev"'
grep -rn "app.listen\|createServer\|uvicorn.run" --include=*.{js,ts,py} -l | grep -v test
grep -rln "if __name__" --include=*.py
cat Dockerfile 2>/dev/null | grep -E "CMD|ENTRYPOINT"
```

## Exercises
1. Find all three entry points in this repo (API, web, mobile) using only the cheat sheet
   commands above — verify against the paths given in this section.
2. Pick an unfamiliar repo. Find its entry point in under 3 minutes using the table in
   "How to identify it." If it's a monorepo, find every deployable's entry point, not just one.

---

# 5. Build Process

## Why it exists
Source code as written is rarely what actually runs — TypeScript compiles to JS, JSX
transforms to function calls, dependencies bundle together, dead code gets eliminated. The
build process is the machinery converting "what a developer wrote" into "what a runtime
executes" — understanding it tells you what's *actually* being deployed, which can differ
non-trivially from the source tree.

## How to identify it
Look for a `build` script in `package.json`, a `Makefile`, or (for compiled languages) the
compiler invocation itself. In a monorepo with a build orchestrator (Turborepo, Nx, Bazel),
also check that tool's config for the task *graph* — which packages build before which.

## Real production example
This repo's root `package.json`:
```json
"scripts": { "build": "turbo run build", ... }
```
`turbo run build` doesn't run one build — it reads the dependency graph between packages
(`apps/web` depends on `packages/shared`) and builds in the correct order, **only rebuilding
what actually changed** since the last build, via content-hash caching. Reading just the root
script tells you almost nothing; the real build behavior lives in `turbo.json`'s task
definitions and each package's own `build` script.

**Next.js's build** (`apps/web`) does more than "compile TypeScript" — it also determines,
per route, whether the page is static, dynamic, or ISR (see `REACT_NEXTJS_MASTERY.md` in
`interview-material/` for the mechanics), which is a build-time decision baked into the
output, not something decided per-request.

## Common mistakes
- **Assuming `npm run build` always means "compile TypeScript."** It can mean bundling,
  minification, static-site generation, Docker image creation, or all of the above chained
  together — read the actual script, don't assume from the name.
- **Not checking for a build cache.** A build that seems suspiciously instant (Turborepo,
  webpack's cache, Next.js's `.next/cache`) is often replaying a cached result — worth knowing
  before you conclude "wow, that was fast" is your machine's raw speed.
- **Ignoring build *output* location.** Where does the built artifact land (`dist/`, `.next/`,
  `build/`)? This matters for the next step — run process — and for writing a correct
  `.dockerignore`/deployment config.

## Mental model
**The build process is a factory line, not a single machine.** Raw material (source) goes in
one end; multiple stations (type-check, transform, bundle, optimize) each do one job in
sequence; a finished, deployable artifact comes out the other end. Understanding one station
in isolation tells you less than understanding the line's order.

## Cheat sheet
```bash
cat package.json | grep '"build"'
cat turbo.json          # or nx.json, lerna.json — the orchestrator's task graph
find . -maxdepth 2 -iname "*.config.*" | grep -v node_modules   # webpack/vite/next config
```

## Exercises
1. Run `pnpm build` in this repo (or read `turbo.json` if you don't want to actually run it)
   and identify, from the task graph, which package builds first and why.
2. In any repo, find the build script and trace it to whatever underlying tool it calls
   (webpack, esbuild, tsc, vite). Read that tool's config file. Note one setting you didn't
   expect.

---

# 6. Run Process

## Why it exists
Build and run are distinct steps, and conflating them is a common source of confusion:
**build** produces an artifact; **run** executes it. Understanding "run" specifically means
understanding how the system starts, what it depends on being available *at startup*
(database, env vars, external services), and how you'd know it started successfully.

## How to identify it
`package.json`'s `start`/`dev` scripts, a `Procfile` (Heroku-style), a platform's dashboard
config (Render/Vercel/Railway "start command"), or a `Dockerfile`'s `CMD`.

## Real production example
This repo's `apps/api` has a deliberate **fail-fast startup** pattern, documented in its own
comment:
```ts
// apps/api/src/lib/config.ts
// Render's /health check, accept traffic, and only fail per-request later.
```
— actually enforced by `loadConfig()` at the very top of `index.ts`, which calls
`process.exit(1)` if required environment variables are missing or malformed, **before the
server ever calls `app.listen()`**. This is a specific, deliberate run-process decision: a
misconfigured deploy crashes loudly and immediately at startup, rather than starting
successfully and then failing mysteriously on the *first real request* that needed the missing
config — which would be far harder to diagnose in production.

The `/health` vs `/ready` split (covered in depth in `PRODUCTION_OPERATIONS_MASTERY.md`) is
also purely a run-process concern — it only matters once the process is actually up and an
orchestrator needs to decide whether to route traffic to it.

## Common mistakes
- **Confusing "the build succeeded" with "the app will run."** A clean build says nothing
  about missing runtime env vars, an unreachable database, or a port conflict — all run-time
  concerns, invisible at build time.
- **Not knowing the difference between dev and prod run modes.** `next dev` and `next start`
  behave meaningfully differently (hot reload vs an optimized production server) — assuming
  they're interchangeable causes real "works on my machine" bugs.
- **Missing implicit runtime dependencies** — a run command that silently assumes a database
  migration has already been applied, or a specific Node version, without stating it anywhere
  obvious (this is exactly what `.nvmrc`/`engines` in `package.json` are for, when present).

## Mental model
**Build is baking the cake; run is serving it.** A perfectly baked cake (clean build) can
still fail to be served correctly if the kitchen (runtime environment — env vars, network,
dependencies) isn't ready when a customer orders — and that failure has nothing to do with how
well the cake was baked.

## Cheat sheet
```bash
cat package.json | grep -E '"start"|"dev"'
cat Procfile 2>/dev/null
# What does startup actually require? Check for a fail-fast config check:
grep -rn "process.exit\|sys.exit" --include=*.{js,ts,py} | grep -iv test
```

## Exercises
1. In this repo, read `apps/api/src/lib/config.ts` in full and list every environment
   variable it treats as required (startup fails without it) vs optional (has a default).
2. For any repo you run locally, deliberately break one required env var and run it. Read the
   resulting error. Does it fail fast and clearly, or does it start and fail confusingly on
   first use? That tells you something real about the codebase's maturity.

---

# 7. Dependency Analysis

## Why it exists
No real system is 100% original code — understanding *what* it depends on, and *how much* of
its actual behavior lives in dependencies versus first-party code, changes how you read
everything else. A bug might live in your code, or three layers down in a dependency you've
never opened.

## How to identify dependencies
`package.json` (`dependencies` vs `devDependencies` — production-needed vs build/test-only),
`requirements.txt`/`pyproject.toml`, `go.mod`, `Cargo.toml`. The **lockfile**
(`package-lock.json`, `pnpm-lock.yaml`, `poetry.lock`) is the ground truth for exact resolved
versions — the manifest only states *ranges*.

## Real production example
This repo is a **pnpm workspace monorepo** — `apps/web`'s `package.json` includes
`"@gooqi/shared": "workspace:*"`. That `workspace:*` protocol is worth understanding
specifically: it means "always resolve to the local `packages/shared` in this repo," not a
version published to npm — a monorepo-internal dependency, symlinked by pnpm rather than
downloaded. Misreading this as an external npm package would send you looking for it on the
npm registry, where it doesn't exist.

`apps/web`'s dependency list also tells you real architectural decisions without opening a
single component file (cross-referenced in `REACT_NEXTJS_MASTERY.md`): `@radix-ui/*` (
unstyled component primitives, not a full design system like MUI), `idb-keyval` (IndexedDB,
not a heavier state library), and the **absence** of Redux/Zustand/TanStack Query — itself a
signal, once you know to look for what's *not* there, not just what is.

## Common mistakes
- **Reading the manifest and assuming it lists exact versions.** `"react": "^19"` is a range;
  the lockfile has the actual resolved version actually installed and running.
- **Never checking `devDependencies` separately from `dependencies`.** Conflating them means
  you can't tell what's genuinely needed in production versus what's only needed to build/test
  — inflates your sense of the runtime's actual footprint.
- **Missing transitive dependencies as a source of behavior.** A bug can originate two or three
  packages deep from something you never directly imported — `npm ls <package>` or
  `pnpm why <package>` shows you the chain that pulled it in.

## Mental model
**Dependencies are a foundation you didn't pour, but the building still stands on it.** You
don't need to re-verify the foundation's engineering every time, but when something above it
cracks unexpectedly, checking whether the foundation shifted (a dependency version bump) is a
legitimate, often-correct first hypothesis.

## Cheat sheet
```bash
cat package.json                    # ranges + prod/dev split
pnpm why <package>                  # or `npm ls <package>` — why is this even installed?
grep "workspace:" apps/*/package.json packages/*/package.json   # internal monorepo deps
git log --oneline -- package-lock.json | head    # how often do deps actually change here?
```

## Exercises
1. In this repo, list every workspace-internal dependency (`workspace:*`) across `apps/` and
   `packages/`. Draw the dependency graph between packages on paper.
2. Pick any dependency in a project you use. Run `pnpm why <it>` (or the npm/yarn equivalent).
   Trace one level of *why* it's actually there — was it a direct choice, or pulled in by
   something else entirely?

---

# 8. Folder Structure Analysis

## Why it exists
Folder structure is the architecture made visible — a well-organized repo's directory layout
tells you the system's major boundaries (by feature, by layer, by deployable) before you read
a single line of implementation.

## How to identify the organizing principle
Ask: are top-level folders organized **by layer** (`controllers/`, `models/`, `views/`), **by
feature** (`auth/`, `billing/`, `search/`), or **by deployable** (`apps/`, `packages/` — a
monorepo)? Most real repos are a hybrid, but one principle usually dominates at the top level,
with a different one nested inside.

## Real production example
This repo is organized **by deployable at the top level** (`apps/`, `packages/`), and **by
feature/layer inside each app**:
```
apps/
  web/      → apps/web/src/app/(app)/sessions/, .../patients/, .../analytics/  (feature-first)
  api/      → apps/api/src/routes/, .../lib/, .../middleware/                  (layer-first)
  worker/   → intentionally empty (see topic 3/4 — legacy, do not use)
packages/
  shared/   → packages/shared/src/asr/, .../llm/, .../resilience/    (capability-first)
mobile/     → a fourth, independently-versioned deployable (Expo/React Native)
supabase/
  migrations/ → 21 numbered files — the database's own linear history
```
**Two different organizing principles, in two different apps, in the same repo — and that's
correct, not inconsistent.** `apps/web` benefits from feature-first (a page and its components
live together); `apps/api` benefits from layer-first (routes are thin, business logic in
`lib/`, cross-cutting concerns in `middleware/`) because API layering tends to be shallower and
more uniform across routes than a UI's feature surface does.

## Common mistakes
- **Assuming one organizing principle applies to the whole repo.** As above — different parts
  of a real system often justify different structures, and that's a sign of judgment, not
  inconsistency, *if* each part's choice makes sense for what that part actually does.
- **Treating every top-level folder as equally important.** `apps/worker/` in this repo *looks*
  structurally significant and isn't — the README explicitly says so. Folder presence alone
  doesn't imply current relevance.
- **Not distinguishing source folders from generated/vendored ones.** `node_modules/`,
  `.next/`, `dist/`, `build/` are usually gitignored but can still appear locally — reading
  them as "part of the codebase" wastes real time on generated output.

## Mental model
**Folder structure is a floor plan, not a room-by-room inventory.** It tells you where the
kitchen is relative to the living room (which parts of the system are near which), not what's
in every drawer — that's what file-by-file investigation (topic 2) is for, once the floor plan
tells you which room to walk into.

## Cheat sheet
```bash
find . -maxdepth 2 -type d | grep -vE "node_modules|\.git|\.next|dist|build"
# For each top-level folder, ask: layer, feature, or deployable? Write one word per folder.
```

## Exercises
1. Map this repo's folder structure at 2 levels deep, labeling each major folder as
   layer-first, feature-first, or deployable-first. Compare against the example above.
2. Pick a repo you don't know. Do the same 2-level mapping in under 5 minutes. Write one
   sentence per top-level folder guessing its purpose *before* opening any file inside it —
   then verify by skimming one file from each.

---

# 9. Tech Stack Identification

## Why it exists
Knowing the language and major frameworks before reading implementation tells you *what
idioms to expect* — a Python FastAPI codebase and a Go net/http codebase solve the same
problem (an HTTP API) with completely different conventions, error-handling patterns, and
file organization norms. Guessing wrong wastes time pattern-matching against the wrong mental
model.

## How to identify it
| Signal | Tells you |
|---|---|
| `package.json` | Node.js/JavaScript/TypeScript — check `"type"` field for ESM vs CommonJS |
| `requirements.txt` / `pyproject.toml` | Python — Poetry vs pip-based tells you tooling maturity |
| `go.mod` | Go |
| `Cargo.toml` | Rust |
| `pom.xml` / `build.gradle` | Java/Kotlin, Maven vs Gradle |
| File extensions in bulk (`find . -name "*.ts" \| wc -l` vs `*.js`) | Actual language mix, not just declared |

**For frameworks specifically:** check the top few `dependencies` (not `devDependencies`) —
`express`/`fastify`/`koa` (Node API framework), `next`/`react`(frontend), `fastapi`/`flask`/
`django` (Python API framework) — the first 5-10 entries usually reveal the stack's shape.

## Real production example
This repo's stack, identifiable from `package.json` files alone, in under a minute, without
reading a single implementation file:
- **Monorepo tooling:** `pnpm@9.15.4` (from `packageManager` field) + Turborepo (`turbo.json`
  present)
- **API:** Express 4, Zod 3 (validation), Vitest 2 + Supertest 7 (testing) — a lean,
  unopinionated Node API stack, not a heavier framework like NestJS
- **Web:** Next.js 15 (App Router era), React 19, Tailwind 3, Radix UI primitives — modern,
  minimal-abstraction frontend stack, no heavy state-management library
- **Mobile:** Expo SDK 52, React Native 0.76 — plus one custom native Kotlin module
  (`mobile/modules/mic-service/`), meaning this isn't a pure-JS Expo app; it has genuine native
  code
- **Database:** Supabase (Postgres + Auth + Storage), raw SQL / Supabase query builder — no
  ORM in this particular app (contrast with CareNexus/Prisma and the LeetCode tracker/Drizzle,
  per `DATA_LAYER_MASTERY.md`)

## Common mistakes
- **Judging the stack by file extension alone, ignoring `devDependencies`.** A `.ts` file
  extension tells you TypeScript is used; it doesn't tell you the actual framework — that's in
  the dependency list, not the extension.
- **Assuming one language for the whole repo.** This repo alone mixes TypeScript (web/api/
  shared/mobile) with Kotlin (the native mic-service module) — a single-language assumption
  would miss real, load-bearing code.
- **Not checking framework *versions*.** "It's Next.js" tells you less than "it's Next.js 15
  with the App Router" — major version differences (Pages Router vs App Router, React 18 vs
  19) change idioms substantially, covered in depth in `REACT_NEXTJS_MASTERY.md`.

## Mental model
**The tech stack is the toolset in the workshop.** Before you start any repair, you check
what's actually on the pegboard — using the wrong idiom (writing Express middleware patterns
inside a FastAPI codebase, say) because you didn't check first produces code that technically
runs but looks foreign to everyone who has to read it after you.

## Cheat sheet
```bash
cat package.json | head -20                    # packageManager, main deps
find . -name "*.ts" -o -name "*.tsx" | grep -v node_modules | wc -l   # language mix, roughly
find . -name "*.py" -o -name "*.go" -o -name "*.kt" | grep -v node_modules | wc -l
cat */package.json 2>/dev/null | grep -E '"(express|fastify|next|react|fastapi|flask)"'
```

## Exercises
1. Identify this repo's full stack (language, monorepo tool, per-app framework, database
   layer, testing framework) using only the cheat sheet commands — verify against the example
   above.
2. Pick a repo in a language you don't normally use. Identify its stack the same way, in under
   5 minutes, without reading implementation code.

---

# 10. Scripts Analysis

## Why it exists
The `scripts` block in `package.json` (or a `Makefile`, or a `justfile`) is the project's
**command palette** — the actual, executable, always-current list of things you're expected to
be able to do: build, test, lint, deploy, clean. Unlike a README, a script can't silently drift
out of date the way prose can — if it's broken, running it fails visibly.

## How to identify them
`package.json`'s `"scripts"` object. In a monorepo, check **both** the root's scripts (which
often orchestrate across packages) and each package's own scripts (which run in that
package's specific context).

## Real production example
This repo's root `package.json`:
```json
"scripts": {
  "build": "turbo run build",
  "dev": "turbo run dev",
  "lint": "turbo run lint",
  "typecheck": "turbo run typecheck",
  "test": "turbo run test",
  "preflight": "node scripts/preflight.mjs",
  "backup": "node scripts/backup.mjs",
  "clean": "turbo run clean && node -e \"fs.rmSync('node_modules', ...)\""
}
```
**Two scripts here are not obvious from name alone, and are exactly the ones worth opening
first:** `preflight` and `backup` are custom project-specific scripts (not Turborepo
delegating to per-package scripts) — meaning this project has operational concerns (a
pre-deploy sanity check, a backup routine) important enough to be codified as a one-command
script rather than left as a manual checklist somewhere. **Custom, non-obviously-named scripts
are almost always worth opening — they usually encode something the team learned the hard
way.**

## Common mistakes
- **Only reading `build`/`dev`/`test` and skipping anything named unusually.** The
  unusually-named ones (`preflight`, `backup`, a project's own `doctor`/`verify`/`sanity`
  script) are frequently the most operationally important, precisely because someone bothered
  to name and script them distinctly.
- **Not distinguishing root scripts from package-level scripts in a monorepo.** Running
  `pnpm test` at the root (which fans out via Turborepo) behaves very differently from `cd
  apps/api && pnpm test` (that package only) — conflating them causes real confusion about
  what actually ran.
- **Never opening the script's actual file** when it points to one (`node scripts/preflight.mjs`)
  — the one-liner in `package.json` is a pointer, not the content.

## Mental model
**Scripts are the project's own instruction manual, written in a language that can't lie by
omission the way documentation can** — if a script is listed, someone considered it important
enough to name and maintain; if it's broken, CI (or your own terminal) tells you immediately,
unlike a stale paragraph in a README.

## Cheat sheet
```bash
cat package.json | grep -A 20 '"scripts"'
# For any script pointing at a file, open that file too:
cat scripts/*.mjs scripts/*.sh 2>/dev/null | head -50
# Compare root scripts vs one package's own:
cat apps/api/package.json | grep -A 10 '"scripts"'
```

## Exercises
1. In this repo, open `scripts/preflight.mjs` and `scripts/backup.mjs`. Write one sentence
   each on what operational risk they exist to catch or mitigate.
2. In any repo, find the script with the least obvious name. Open it. Write down what it
   actually does and guess why the team decided it needed to be a script rather than a manual
   step or a line in the README.

---

# 11. Configuration Files

## Why they exist
Configuration separates **what varies between environments** (a database URL, an API key, a
feature flag) from **what doesn't** (the actual application logic) — so the same code can run
correctly in development, staging, and production without being edited per environment.

## How to identify them
`.env`/`.env.example`, `config/` directories, framework-specific config
(`next.config.js`, `tsconfig.json`, `vite.config.ts`), and — in this repo specifically —
`app.config.js` (Expo's *dynamic* config, JavaScript rather than static JSON).

## Real production example — a genuine config-file gotcha from this session
This repo's mobile app uses `mobile/app.config.js` — a **dynamic** Expo config (a JS file that
computes config, versus the simpler static `app.json`). This has a real, non-obvious
consequence: `eas build:configure` **cannot automatically write into a dynamic config file** —
it can only edit static JSON. Running it against this repo printed an explicit warning and
required manually pasting the generated `projectId` into `app.config.js` by hand — a config
detail invisible until you actually try to configure the tool, and exactly the kind of thing
"how to identify it" alone (just knowing the file exists) wouldn't tell you; you have to know
*this specific tool's* relationship to *this specific config format*.

**Two config-related account/ownership bugs also happened in this exact repo during Android
setup:** `app.config.js`'s `owner` field and the EAS `projectId` in `extra.eas.projectId` must
refer to the *same* EAS account — a mismatch (switching logged-in accounts without updating
`owner`) produced `Entity not authorized: AppEntity[...]`, an error that looks like a
permissions problem but is actually a **stale config value pointing at the wrong account.**
Config files that reference external account/project IDs are a real, recurring source of
confusing errors precisely because the error message describes the *symptom* (unauthorized),
not the *cause* (two files disagreeing about which account owns what).

## Common mistakes
- **Committing real secrets into a config file meant to be an example** (`.env` instead of
  `.env.example`) — always double-check what's tracked in git versus what's a local-only file,
  and never trust "it's just a config file" as a reason to skip a secrets check before committing.
- **Assuming all config formats behave the same way.** Static JSON config (`app.json`) and
  dynamic JS config (`app.config.js`) look similar but have genuinely different tooling
  compatibility, as above — the format isn't cosmetic.
- **Not checking for environment-specific overrides.** A single `config.ts` might read
  `process.env.NODE_ENV` and branch — missing that means you're reading only one of several
  possible runtime behaviors.

## Mental model
**Config files are the building's thermostat, not its blueprint.** They don't change what the
building *is*, but they change how it *behaves* right now — and, as with a thermostat two
people have both quietly adjusted (two config files disagreeing about which account owns a
project), a config mismatch often produces a confusing symptom far from its actual cause.

## Cheat sheet
```bash
find . -maxdepth 2 -iname "*.config.*" -o -iname ".env*" | grep -v node_modules
git log --oneline -- .env    # should return NOTHING — if it doesn't, a secret may be exposed
diff .env.example .env 2>/dev/null   # what's actually configured locally vs documented
```

## Exercises
1. In this repo, read `mobile/app.config.js` and `mobile/eas.json` together. Identify every
   value that must match *across* the two files for a build to succeed (hint: `owner`,
   `projectId`, the Android `package` name).
2. In any repo, run `git log --oneline -- .env` (or any file that looks like it should hold
   secrets). If it returns commits, that's a real, actionable finding — not just an exercise.

---

# 12. Debugging Startup Failures

## Why this deserves its own topic
Nothing teaches "how does this system actually boot" faster than a **real failure at boot
time** — every other topic in this book is passive reading; this one is what happens the
moment you try to actually run something and it doesn't work. This section is built entirely
from a real, multi-step debugging session that happened in this exact repo's `mobile/`
directory — not a hypothetical.

## The method — narrow the failure to one layer at a time
```
1. Read the error message literally, first — before theorizing
2. Identify WHICH layer failed: dependency resolution? config? compilation? runtime?
3. Fix ONLY that layer's failure
4. Re-run. A DIFFERENT failure later in the pipeline usually means the last fix worked.
5. Repeat until it runs.
```
**Step 4 is the part people misunderstand under pressure — a new, different error is often
good news**, not a sign you made things worse. It means the process got further than before.

## A real worked example — five real failures, five real layers, one repo

**Failure 1 — a Kotlin/Compose version mismatch**, at Gradle *compilation*:
```
This version (1.5.15) of the Compose Compiler requires Kotlin version 1.9.25
but you appear to be using Kotlin version 1.9.24
```
**Layer:** dependency version compatibility, not application code. **Fix:** pin the Kotlin
version explicitly in `expo-build-properties` config. **How we knew it was this layer, not
something in our own Kotlin:** the failing task was `:expo-modules-core:compileDebugKotlin` —
a *dependency's* module, never touched by hand.

**Failure 2 — a plugin that doesn't exist in this SDK version**, at Gradle *configuration*:
```
Plugin with id 'expo-module-gradle-plugin' not found.
```
**Layer:** build tooling API mismatch — a fix meant for a newer Expo SDK line applied to an
older one. **Fix:** use the SDK-appropriate module-wiring approach instead. **The lesson: a
fix that's correct for one version of a tool can be a *new* bug in a different version** —
always confirm a fix's applicability to the exact version in use, don't just pattern-match a
solution from search results without checking the version it applies to.

**Failure 3 — a 151 MB upload where 0.9 MB was expected**, not a crash at all, just a warning:
```
Your project archive is 151 MB. You can reduce its size...
```
**Layer:** build *packaging* — the tool doing exactly what it was told, archiving far more
than intended because a monorepo config caused it to bundle the whole repo, not just the
mobile app. **The lesson: not every problem is a crash — a suspicious warning is worth chasing
even when the build "succeeds," because packaging correctness matters** (and in this exact
case, the sloppy first fix for it created a NEW real bug — see Common Mistakes below).

**Failure 4 — a package present in the lockfile's dependency graph but absent from disk:**
```
Error: The required package `expo-asset` cannot be found
```
**Layer:** dependency resolution — `npm`'s lockfile listed the dependency edge but never
actually materialized the package in `node_modules`. **Fix:** explicit reinstall of the
specific missing packages, not a blind full reinstall (which had already been tried and hadn't
fixed it — evidence the corruption was in specific entries, not the whole tree).

**Failure 5 — correct locally, wrong on the server**, an authorization error that wasn't
actually about permissions:
```
Entity not authorized: AppEntity[...]
```
**Layer:** environment/account mismatch, not code or build at all — a config file
(`app.config.js`'s `owner`) pointed at a different account than the one currently logged in.
**The lesson: an error message describes a symptom, and the symptom's vocabulary
("unauthorized") can actively mislead you about the real layer the problem lives in** — this
looked like a permissions bug and was actually a stale config value.

**Five failures, five different layers** (version compatibility → tooling API → packaging →
dependency resolution → account config) — **and critically, each fix revealed the next
problem rather than the whole problem at once.** That's normal, not a sign anything was done
wrong.

## Common mistakes
- **Trying a fix without confirming what layer it addresses**, and being surprised when the
  same class of error resurfaces in a different form.
- **Force-fixing a warning by deleting things blindly.** During Failure 3 above, an early
  overly-broad ignore pattern (meant to shrink the archive) also silently *excluded a real
  source file the build needed* — the fix for one problem (archive size) briefly created
  another (a missing native module) by being too aggressive. **A narrow, verified fix beats a
  broad, unverified one — always check what a broad exclusion pattern actually matches before
  trusting it.**
- **Giving up on a "worked before" assumption.** "It worked yesterday" is a hypothesis to
  verify (what changed — a dependency update? an account switch? a config edit?), not a reason
  to skip investigating today's actual error.
- **Reading only the last line of a stack trace.** The *first* error in a long log is often
  the root cause; everything after it can be cascading noise from the build system giving up
  partway through (this happened literally in Failure 2 above — a second, unrelated-looking
  error was purely a cascade from the first).

## Mental model
**Debugging a startup failure is peeling an onion, not defusing a bomb.** There's no single
wire to cut — there are layers, and you remove exactly one at a time, re-checking after each,
rather than guessing at the whole problem's shape from the outside. Each new error after a fix
is a sign you're one layer closer, not a sign of failure.

## Cheat sheet
```
1. Copy the EXACT error text — don't paraphrase from memory
2. Identify the failing task/step name — it usually names the layer directly
   (compileKotlin = compilation; npm install = dependency resolution; etc.)
3. Search for that exact error text, not a paraphrase — exact strings find exact matches
4. Apply the NARROWEST fix that addresses exactly this layer
5. Re-run. New error → progress. Same error → the fix didn't address the real layer.
```

## Exercises
1. Reproduce the reasoning above without looking: given only the five error messages quoted
   in this section (in order), guess which layer each belongs to, before reading the given
   answer. Check yourself.
2. Next time you hit a real startup failure in any project, write down the exact error text,
   name the layer before attempting a fix, and note afterward whether you were right. Do this
   deliberately for your next five real bugs — it's the fastest way to internalize this skill.

---

# 13. Universal Checklist

**One page. Print it, or keep it open, the next time you open an unfamiliar repository.**

## Orientation (5-10 minutes, no implementation reading yet)
- [ ] Read `README.md` — can you state the project's purpose in one sentence?
- [ ] `ls -la` — note every hidden file; open `.github/workflows/*.yml` and `.env.example`
- [ ] `find . -maxdepth 2 -type d` — map the top-level structure; label each folder layer/
      feature/deployable
- [ ] Identify the tech stack from manifest files, not file extensions alone
- [ ] Find every entry point (one per deployable, if it's a monorepo)

## Mechanics (10-15 minutes)
- [ ] Read every script in `package.json` (or equivalent) — especially unusually-named ones
- [ ] Identify the build process and what artifact it produces, and where
- [ ] Identify the run process — what's required at startup, and does it fail fast or fail
      confusingly on first real use
- [ ] Skim `dependencies` vs `devDependencies` — what's genuinely load-bearing at runtime
- [ ] Check the lockfile exists and is committed (a missing lockfile is itself a real signal)

## Depth (as needed for your actual task)
- [ ] Pick ONE concrete scenario and trace it, entry point to completion, file by file
- [ ] Read the tests for anything you're about to touch — often the clearest spec available
- [ ] Note anything that looks like it should matter but the README/docs say doesn't (a
      "legacy, do not use" folder) — and trust that note over the folder's apparent significance
- [ ] If something fails while you're exploring: narrow to one layer before attempting a fix

## The one-sentence version of this whole book
**Orient before you read, read in execution order not folder order, and when something
breaks, find the layer before you find the fix.**
