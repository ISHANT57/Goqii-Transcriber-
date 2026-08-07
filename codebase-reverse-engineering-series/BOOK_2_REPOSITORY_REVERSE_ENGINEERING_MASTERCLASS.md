# Codebase Reverse Engineering Series
## Book 2 — Repository Reverse Engineering Masterclass

**Relationship to Book 1:** Book 1 taught the workflow, the README, hidden files, entry
points, and the build/run distinction — read it first if you haven't. Book 2 goes deeper on
exactly one thing Book 1 only touched briefly: **the manifest and config files themselves** —
every ecosystem's version of `package.json`, every lockfile format, Docker, Make, CI/CD — and
adds what a senior engineer actually does with them under real pressure: diagrams, debugging
under load, and the interview questions this skill actually gets tested with.

---

## Production Story

It's your first week. A director pings you: *"The transcription pipeline is dropping audio
for 3% of sessions. Can you take a look before end of day?"*

You have never opened this repository before. You have four hours, a Slack thread with no
useful detail, and a codebase you did not write. **This is the actual job.** Nobody hands a
senior engineer a clean, familiar system and asks them to debug it — they hand you *this*:
unfamiliar, urgent, and real.

## The Business Problem

Every hour this bug survives, a doctor's consultation risks being lost — which, for a clinical
product, isn't a minor inconvenience, it's a compliance and trust failure. The business does
not care how elegant your eventual fix is. It cares how fast you can go from **"I've never
seen this code"** to **"I understand exactly where the failure lives"** — because everything
useful you do afterward depends on that understanding existing first.

## Why This Repository Exists

Not "why does this *codebase* exist" — every file in it exists because *some engineer, at some
point, needed the build system, the runtime, or a teammate to know something*, and encoded
that knowledge as a file instead of a conversation that would be forgotten. `package.json`
exists so npm knows what to install without asking a human. `tsconfig.json` exists so the
compiler doesn't need to be told, by hand, on every invocation, how strict to be. **A
repository is a system's memory of decisions its authors don't want to re-explain.** Reading
it well means learning to hear those decisions in files that were never written as prose.

## How Senior Engineers Actually Investigate

Not linearly, and not by reading everything. A senior engineer runs a **fast triage pass**
(minutes, not hours) to build a rough map, then goes deep **only** where the map says the
problem must live. The rest of this book is that triage pass, formalized — file type by file
type, question by question — so it stops being instinct you either have or don't, and becomes
a procedure you can run on any repository, in any language, under real time pressure.

---

# Part I — The Manifest & Lockfile Atlas

**Why this deserves its own part.** Book 1 told you *that* manifests and lockfiles matter.
This part teaches you to read **every major ecosystem's version of them**, fast, including the
ones you'll never touch in this specific repo — because the *skill* transfers even when the
*language* doesn't, and a senior engineer routinely gets dropped into a stack they don't use
daily.

**A grounding note, honestly stated:** entries marked 📍 **This repo** are quoted directly from
`gooqi-medical-transcriber` — real paths, real content. Entries marked 🌐 **General pattern**
describe widely-known, public ecosystem conventions (npm's, Go's, Rust's, Python's own
documented formats) — not a claim about a specific external repository's exact contents, which
I haven't read in this session. Know the difference when you cite either kind in an interview.

---

## `package.json` 📍 This repo

**What it is:** the Node.js/JavaScript ecosystem's manifest — declares the package's identity,
its dependency *ranges* (not exact versions), and its `scripts`.

**Why it exists:** npm needs a machine-readable contract for "what does this package need to
run," and `scripts` gives every project the same predictable command surface
(`npm run build`) regardless of what actually happens underneath.

**Real example — this repo's root:**
```json
{
  "packageManager": "pnpm@9.15.4",
  "engines": { "node": ">=20.0.0" },
  "scripts": { "build": "turbo run build", "dev": "turbo run dev", ... }
}
```
`packageManager` is a real, load-bearing field — it pins the *exact* package manager version
via Corepack, so "works on my machine" can't come from two developers silently using different
pnpm versions. `engines` documents (but by default doesn't *enforce*, unless `engine-strict` is
set) a minimum Node version.

**Read it in under 30 seconds:** `name`, `version` → identity. `scripts` → the command
surface. `dependencies` → runtime footprint. `devDependencies` → build/test-only, never
shipped. `workspaces` (or a sibling `pnpm-workspace.yaml`) → this is a monorepo.

**Common mistake:** treating `"react": "^19"` as "exactly React 19." It's a **range** — `^`
allows any 19.x.x; the *actual* resolved version lives only in the lockfile.

---

## `package-lock.json` / `pnpm-lock.yaml` / `yarn.lock` / `bun.lock` 📍 pnpm-lock.yaml is real here

**What they are:** the **exact, resolved dependency tree** — every package, every exact
version, every transitive dependency, hashed for integrity. Four different formats, same job:
make an install **reproducible** across machines and time.

**Why they exist:** without one, `^19.0.0` could resolve to `19.0.0` on your machine today and
`19.3.1` on a teammate's machine next week — both "valid" per the manifest's range, but
potentially behaviorally different. The lockfile freezes the resolution so `npm ci`/`pnpm
install --frozen-lockfile` installs **identically**, every time, everywhere — which is exactly
why your own CI pipeline (Book 1, Git/Docker/DevOps) runs `pnpm install --frozen-lockfile` and
**fails the build** if the lockfile and manifest have drifted apart, rather than silently
re-resolving.

**Real example — this repo's `pnpm-lock.yaml`:**
```yaml
lockfileVersion: '9.0'
settings:
  autoInstallPeers: true
importers:
  .:
    devDependencies:
      '@types/node':
        specifier: ^22.10.2
```
Note the structure: `specifier` (what the manifest asked for) is recorded **separately** from
the resolved version elsewhere in the file — the lockfile's whole job is bridging that gap
permanently.

| Format | Ecosystem | Notable trait |
|---|---|---|
| `package-lock.json` | npm | JSON, verbose, one entry per resolved package + its dependency chain |
| `pnpm-lock.yaml` | pnpm | YAML, tracks `specifier` vs resolved separately (as above); pnpm's content-addressable store means this lockfile also implies a very different `node_modules` layout (symlinked, not flat) |
| `yarn.lock` | Yarn | Custom terse format, not JSON/YAML — was the original lockfile concept, npm and pnpm followed |
| `bun.lock`/`bun.lockb` | Bun | `bun.lockb` is **binary** — not human-diffable in a PR without `bun` itself; newer Bun versions default to a text `bun.lock` specifically to fix this |

**Common mistake — the one that actually breaks builds:** editing `package.json` by hand
(bumping a version) without regenerating the lockfile. The two files now disagree, and a
frozen-lockfile install (exactly what your own CI does) fails loudly — which is the *correct*
behavior, not a bug in CI.

**War story context:** this exact repo hit a lockfile corruption bug during real Android
build work this session — `pnpm-lock.yaml` recorded `expo-asset` as a dependency **edge** of
`expo`, but no actual tree entry existed for it, so `node_modules/expo-asset` never got
created. Deleting and regenerating the lockfile reproduced the *same* corruption — proof it
wasn't a stale-cache problem. The fix was making `expo-asset` a **direct** dependency, which
forced npm to resolve it properly. Full story in Part IV.

---

## `requirements.txt` / `pyproject.toml` 🌐 General pattern

**What they are:** Python's dependency declarations. `requirements.txt` is the older, simpler
form — one package per line, often pinned exactly (`fastapi==0.115.0`). `pyproject.toml` is
the modern, standardized form (PEP 518/621) — can declare dependencies, build system, and
tool config (`[tool.black]`, `[tool.ruff]`) all in one file.

**Why both still exist:** `requirements.txt` predates `pyproject.toml` by years and is still
what many deployment pipelines expect (`pip install -r requirements.txt`); `pyproject.toml`
is where the ecosystem is converging, especially with Poetry/PDM/uv as the resolver.

**Read it fast:** a bare `requirements.txt` with no version pins at all is a red flag — it
means the project has no lockfile-equivalent, and "works today" isn't guaranteed to "work next
month" when a transitive dependency ships a breaking change. Look for `requirements-lock.txt`,
a Poetry `poetry.lock`, or a `uv.lock` as the actual reproducibility guarantee, the same role
`pnpm-lock.yaml` plays here.

**Common mistake:** assuming `requirements.txt` alone is a lockfile. Unless every line is
pinned to an exact version **and** the file was generated by freezing an actual resolved
environment (`pip freeze`), it's closer to a manifest than a lock — genuinely different
guarantees, same visual shape.

---

## `Cargo.toml` / `Cargo.lock` 🌐 General pattern

**What they are:** Rust's manifest and lockfile — same manifest/lock split as npm, and
notably one of the ecosystems that got the *lockfile-for-applications-and-libraries-alike*
model right early; Rust's tooling has treated `Cargo.lock` as first-class since early on.

**Read it fast:** `[dependencies]` in `Cargo.toml` uses semver ranges like npm's `^`;
`Cargo.lock` pins exact versions + a source hash per crate. `[workspace]` at the root, with
`members = [...]`, is Rust's monorepo mechanism — directly analogous to this repo's
`pnpm-workspace.yaml`.

**Common mistake:** committing `Cargo.lock` inconsistently — the Rust ecosystem convention is
**always commit it for binaries/applications** (reproducible builds matter), and it's
debated/often omitted for pure libraries (so consumers can resolve compatible versions
themselves) — knowing *which* convention applies tells you something about the project's
nature before reading a line of Rust.

---

## `go.mod` / `go.sum` 🌐 General pattern

**What they are:** Go's manifest (`go.mod` — module path, Go version, `require` directives)
and its lockfile-equivalent (`go.sum` — cryptographic checksums of every dependency, for
integrity verification, not primarily for version pinning the way `package-lock.json` is).

**Why the split is philosophically different:** Go's module resolution (Minimal Version
Selection) is more deterministic *by design* than npm's range-based resolution — `go.sum`
exists mainly to verify you're getting the exact bytes you expect, not primarily to solve the
"what version resolved" ambiguity problem lockfiles solve elsewhere.

**Read it fast:** the first line of `go.mod` is the module's own import path (often a GitHub
URL) — that alone tells you where this code is meant to be imported *from*, elsewhere.
`require` blocks list direct dependencies; `// indirect` comments mark transitive ones Go
decided to pin explicitly.

---

## `pom.xml` / `build.gradle` 🌐 General pattern

**What they are:** Java/Kotlin's manifests — Maven's XML-based `pom.xml`, or Gradle's
Groovy/Kotlin-DSL `build.gradle`(`.kts`). Both declare dependencies, plugins, and build
lifecycle steps.

**Why two competing formats exist in one ecosystem:** Maven came first and is rigidly
convention-based (a fixed lifecycle: validate → compile → test → package → verify → install →
deploy); Gradle came later specifically to allow **programmable** build logic (it's genuinely
a DSL, not just declarative config) at the cost of more ways to get it wrong. **You've already
used Gradle for real** — `mobile/modules/mic-service/android/build.gradle` in this repo's own
mobile app is exactly this format, just for an Android library module rather than a full Java
service.

**Read it fast (Maven):** `<dependencies>` for what's needed; `<build><plugins>` for what
happens during the build lifecycle; `<parent>` if it inherits from a parent POM (Maven's
version of this repo's `tsconfig.base.json` inheritance pattern).

---

## `Dockerfile` / `docker-compose.yml` 🌐 General pattern — not present in this repo

**What they are:** a `Dockerfile` is a recipe for building one container image, layer by
layer. `docker-compose.yml` orchestrates **multiple** containers together (an app, a database,
a cache) for local development or simple deployments.

**Why they exist:** to eliminate "works on my machine" at the *operating system* level, not
just the dependency level — a container packages the runtime, the OS libraries, and the app
together, so "it runs on my machine" and "it runs in production" become the same claim.

**Read a Dockerfile fast:**
```dockerfile
FROM node:20-slim AS build      # base image — what OS/runtime this starts from
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install                 # cached unless the lockfile above changed
COPY . .
RUN pnpm build
FROM node:20-slim                # a SECOND stage — multi-stage build
COPY --from=build /app/dist ./dist
CMD ["node", "dist/index.js"]    # the actual entry point, in container form
```
Multi-stage builds (two `FROM` lines) exist so the shipped image doesn't carry your compiler
or dev dependencies — smaller, safer, faster to deploy. `CMD`/`ENTRYPOINT` is the container's
entry point, directly analogous to Book 1's topic 4.

**Why it's genuinely absent here, and what that tells you:** this repo deploys to Render
(API) and Vercel (web) — both platforms detect and build directly from source (buildpacks,
framework auto-detection) without you needing to author a Dockerfile yourself. **Absence of a
Dockerfile is itself a signal**: this system was deliberately kept deployable without owning
its own container build — a real, valid choice for a two-service system on managed platforms,
not an oversight.

**Common mistake:** assuming every serious production system uses Docker. Plenty of real,
production, revenue-generating systems (this one included) deploy successfully without one —
Docker solves a specific problem (environment parity, portability across infra) that doesn't
apply equally to every deployment target.

---

## `Makefile` 🌐 General pattern — not present in this repo

**What it is:** a build-automation tool older than nearly everything else on this list — a set
of named `targets`, each a shell command sequence, with **dependency tracking between targets**
based on file timestamps (its original purpose: recompile only what changed, in C/C++ projects).

**Why it still shows up in modern repos:** as a **universal command palette**, independent of
language — a `Makefile` with `make build`, `make test`, `make dev` works identically whether
the actual project is Python, Go, or a polyglot mix, which is genuinely useful in a
multi-language repo where `package.json`'s `scripts` wouldn't naturally apply.

**Read it fast:**
```makefile
build:              # target name
	go build -o bin/app ./cmd/app   # MUST be a literal TAB, not spaces — classic gotcha

test: build          # "test" depends on "build" running first
	go test ./...
```
**Common mistake:** editing a Makefile with an editor that converts tabs to spaces. Make's
target bodies **require literal tab characters** — a space-indented command is a syntax error,
and it's one of the most notorious footguns in this entire list precisely because the error
message rarely says "you used spaces" directly.

---

## `.env` / `.env.example` 📍 This repo

Covered in depth in Book 1 (topic 3/11) — the short version: `.env` holds real secrets and
must **never** be committed (`git log --oneline -- .env` should return nothing, ever);
`.env.example` documents every variable's *purpose* without real values, and — as this repo's
own `.env.example` shows for `SUPABASE_JWT_SECRET` — a well-written one explains **why** a
variable might be optional, not just that it exists.

---

## `.gitignore` 📍 This repo (including its own real bug)

**What it is:** patterns telling git which files to never track — build output, dependencies,
secrets, OS cruft (`.DS_Store`).

**The trap, proven in this exact repo:** patterns without a leading `/` match **at every
depth**, not just the root. `mobile/.gitignore` originally had a bare `android/` — meant to
ignore the repo root's old TWA build output — but it also matched
`mobile/modules/mic-service/android/`, silently excluding a **hand-written native Kotlin
module** from every commit for real, across multiple pushes, before anyone noticed. Full story
in Part IV.

---

## `tsconfig.json` 📍 This repo — including a real inheritance pattern

**What it is:** TypeScript's compiler configuration — target JS version, module resolution
strategy, strictness flags, what to include/exclude.

**Real example — this repo's inheritance chain:**
```json
// apps/api/tsconfig.json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "outDir": "dist", "rootDir": "src", ... },
  "include": ["src"]
}
```
`extends` pulls in a **shared root config** (`tsconfig.base.json`) so every package in the
monorepo agrees on baseline strictness/target, while each package layers its own specifics
(output directory, included files) on top — directly the same pattern as Maven's `<parent>`
POM inheritance above, expressed in TypeScript's own config format. **Recognizing this same
"shared base + per-package override" shape across two completely unrelated ecosystems is
exactly the transferable pattern-recognition this book is trying to build.**

**Read it fast:** `strict: true` (or its individual flags: `strictNullChecks`,
`noImplicitAny`) tells you how much type safety the team actually enforces — a codebase with
`strict: false` will have far more `any` leakage and runtime type surprises than one with it on.

---

## Build Configs (`next.config.js`, `vite.config.ts`, `webpack.config.js`) 📍 next.config exists here

**Why they exist:** the framework/bundler's own defaults are rarely exactly right for a real
project — these files are the escape hatch: custom redirects, environment variable exposure
rules, plugin registration, output mode.

**What to check first, always:** for Next.js specifically — `output` (standalone vs default,
which changes deployment shape entirely), `images.domains`/`remotePatterns` (which external
image hosts are allowed), and any `redirects()`/`rewrites()` (silent URL-level behavior that
won't show up anywhere else in the codebase, and is genuinely easy to miss if you only read
route files).

---

## Deployment Configs (`render.yaml`, `vercel.json`, platform dashboards) 🌐 General pattern

**Why they exist:** to make deployment **declarative and versioned** instead of a set of
manual dashboard clicks someone has to remember and repeat — the same motivation as
Infrastructure-as-Code generally.

**Read it fast:** look for the **health check path** (ties directly to Book 1's `/health` vs
`/ready` distinction — misconfigured here, a platform can restart a perfectly healthy
instance), the **build command** and **start command** (may differ from local dev commands),
and **environment variable references** (often just names, with real values injected by the
platform's own secret store — never committed).

**This repo's actual deployment shape, inferable without a deployment config file at all:**
`turbo.json`'s `globalEnv` lists `NEXT_PUBLIC_API_URL` alongside Render/Supabase-specific
variables — a strong signal the web app and API are deployed **separately**, to different
platforms, communicating over a public URL rather than sharing a process. You can derive real
architecture from environment variable *names* alone, before finding any explicit deployment
config.

---

## CI/CD Configs (`.github/workflows/*.yml`) 📍 This repo, quoted exactly (see Book 1 for full breakdown)

```yaml
- pnpm install --frozen-lockfile
- pnpm lint
- pnpm typecheck
- pnpm test
- pnpm build
```
The single most valuable thing about a CI config: **it cannot lie.** A README can go stale; a
CI pipeline that claims to run tests either actually runs them, visibly, on every PR, or the
badge on the README turns red — which is exactly why senior engineers trust `.github/
workflows/*.yml` over prose documentation when the two disagree.

---

# Part II — How to Identify Everything, Fast

| Dimension | Primary signal | Secondary signal |
|---|---|---|
| **Language** | File extensions in bulk (`find . -name "*.ts" \| wc -l`) | Manifest file type (`package.json` vs `go.mod` vs `Cargo.toml`) |
| **Framework** | Top 5-10 entries in `dependencies` (not `devDependencies`) | Folder conventions (`app/` router = Next.js App Router; `pages/` = older Next.js or a different framework entirely) |
| **Runtime** | `engines` field, `.nvmrc`, a Dockerfile's `FROM` line | CI config's `setup-node`/`setup-python` step and its version pin |
| **Package manager** | `packageManager` field, or which lockfile is present | A `pnpm-workspace.yaml` vs `"workspaces"` in `package.json` (pnpm vs npm/Yarn workspaces) |
| **Build tool** | The `build` script's actual command | A dedicated config file (`vite.config.ts`, `webpack.config.js`, `turbo.json`) |
| **Deployment target** | `vercel.json`/`render.yaml`/`Dockerfile`, or their absence | Environment variable *names* in `.env.example` (a `NEXT_PUBLIC_*` prefix implies Vercel/Next.js conventions) |
| **Database** | Client library in `dependencies` (`@supabase/supabase-js`, `pg`, `mongoose`) | A `migrations/` folder's file naming convention |
| **Authentication** | Auth-related dependency (`@supabase/ssr`, `passport`, `next-auth`) | Middleware files checking an `Authorization` header |
| **API style** | Route file conventions (REST-shaped paths vs a single GraphQL endpoint) | A schema file (`.graphql`, an OpenAPI spec) |
| **Architecture** | Top-level folder organization (Book 1, topic 8) | Whether one `package.json` exists or many (monolith vs monorepo) |

**The meta-skill this table teaches:** every one of these is answerable **without reading
implementation code** — purely from manifests, config, and folder shape. That's the entire
point of a fast triage pass: build the map before you start reading rooms.

---

# Part III — The Six Questions, With Diagrams

## Question 1: "What is this project?"
**Answer in one sentence, sourced from the README + the dependency list's top entries**, not
from guessing at folder names. For this repo: *"A monorepo clinical transcription platform —
Next.js web app + Express API + Postgres — that turns recorded doctor-patient audio into
structured notes."* You should be able to produce this sentence inside 5 minutes on any repo,
per Book 1 topic 1.

## Question 2: "How does it run?"
Answered by Book 1 topics 5-6 (build vs run) — the short version restated: **build** produces
an artifact, **run** executes it against a real environment. Know both separately; conflating
them is the most common confusion new engineers on a repo have.

## Question 3: "Where does execution begin?"

### Architecture diagram — this repo, derived entirely from Parts I-II above
```
┌─────────────────────────────────────────────────────────────────┐
│                         gooqi-medical-transcriber                │
│                    (pnpm workspace + Turborepo)                  │
│                                                                    │
│  ┌──────────────────┐         ┌──────────────────────────┐      │
│  │   apps/web        │  HTTP   │   apps/api                │      │
│  │   Next.js 15       │───────▶│   Express 4                │      │
│  │   (Vercel)          │        │   entry: src/index.ts      │      │
│  │   entry: app router  │        │   (Render, always-on)      │      │
│  └──────────────────┘         └────────────┬───────────────┘      │
│                                              │                     │
│                                 ┌────────────▼───────────────┐    │
│                                 │  packages/shared              │    │
│                                 │  ASR/LLM provider abstraction  │    │
│                                 │  circuit breaker, retry/backoff  │    │
│                                 └────────────┬───────────────┘    │
│                                              │                     │
│  ┌──────────────────┐                       │                     │
│  │  mobile/           │                       ▼                     │
│  │  Expo/React Native  │───────────▶  Supabase (Postgres, Auth, Storage) │
│  │  entry: index.js     │  HTTP                                    │
│  └──────────────────┘                                             │
│                                                                    │
│  apps/worker/  — EMPTY, legacy, do not use (see Book 1, topic 4) │
└─────────────────────────────────────────────────────────────────┘
```
**This diagram was built entirely from Parts I and II — manifests, folder structure, and
environment variable names — without opening a single route handler.** That's the actual
payoff of everything above it in this book.

## Question 4: "How does data flow?"

### Request-flow diagram — a real, traceable path through this system
```
Doctor's browser
   │  POST /sessions/:id/chunks  (multipart, one audio chunk)
   ▼
apps/api/src/index.ts               ── requestContext middleware assigns correlationId
   │
   ▼
apps/api/src/routes/sessions.ts     ── multer parses the upload, row upserted
   │
   ▼
Postgres: audio_chunks table         ── chunk persisted, contiguous-index checked later
   │
   ▼  (on finalise-audio)
apps/api/src/lib/jobs.ts             ── job enqueued in processing_jobs (durable, Postgres-backed)
   │
   ▼  (async, on the next poll tick)
apps/api/src/lib/jobs.ts: claimNext() ── compare-and-swap claim, WHERE status='pending'
   │
   ▼
packages/shared/src/asr/factory.ts   ── selects the configured ASR provider
   │
   ▼
packages/shared/src/asr/providers/*  ── vendor API call, wrapped in circuit breaker
   │
   ▼
Postgres: transcripts table           ── result written, job marked done
```
**Notice this is the exact same flow Book 1's File-by-File Investigation exercise asked you to
trace — here it's drawn, not just described.** Both forms matter: prose for depth, a diagram
for holding the whole shape in your head at once, especially useful on a whiteboard in an
actual interview.

## Question 5: "Where should I make changes?"
The honest, senior answer: **as close to the actual behavior as possible, and never in a
generated or vendored file.** Concretely: check `.gitignore` first (is this file even
tracked?), check whether it's inside `node_modules`/`dist`/`.next` (generated — never edit
directly), and check whether a "legacy, do not use" note exists (this repo's own
`apps/worker/README` note is exactly this signal) before assuming a plausible-looking folder
is the right place.

## Question 6: "How do I debug startup?"
Covered in full, with a new worked example, in Part IV below.

---

# Part IV — Production War Stories

**These are real.** Both happened in this exact repository, during actual build work earlier
in this engagement — not invented for teaching purposes.

## War Story 1: The Lockfile That Lied

**The setup:** setting up the mobile app's Android build via EAS. `npx expo export:embed`
failed:
```
Error: The required package `expo-asset` cannot be found
```
**The investigation:** `expo@52.0.49`'s own `package.json` clearly listed `expo-asset:
~11.0.5` as a dependency. `node_modules/expo-asset` didn't exist on disk. First hypothesis:
stale lockfile — delete `node_modules` and `pnpm-lock.yaml`, reinstall from scratch.

**The twist:** the corruption **reproduced identically** after a full clean reinstall. That
ruled out "stale cache" and pointed at something structurally wrong in how the dependency
graph was being resolved — not a caching problem, a **resolution** problem.

**The fix:** promote `expo-asset` and `expo-font` to **direct** dependencies in `package.json`
instead of relying on them resolving transitively through `expo`. Once explicit, npm was
forced to actually materialize them in `node_modules`.

**The lesson, stated as a principle:** *when a dependency is declared but not delivered, and
regenerating the lockfile doesn't fix it, stop trusting the lockfile as the source of truth
and make the dependency explicit instead.* A senior engineer doesn't keep re-running the same
"fix" hoping for a different result — the identical failure after a clean reinstall was the
signal to change *hypothesis*, not just retry the same one.

## War Story 2: The Ignore Pattern That Ate a Kotlin Module

**The setup:** `mobile/.gitignore` contained a bare `android/` line — written with the repo
root's old TWA (Trusted Web Activity) build artifacts in mind.

**The business impact, stated plainly:** a bare `android/` pattern matches **at every depth**,
not just the root. `mobile/modules/mic-service/android/` — a hand-written native Kotlin
module implementing a foreground microphone service — matched too. **Every commit that touched
that module silently excluded it from git.** The public GitHub repository had a config file
(`expo-module.config.json`) registering a Kotlin class that, on the remote, did not exist.
Anyone cloning the repo fresh would hit a build failure with no obvious cause — the code was
right there locally the whole time; only the *push* was silently wrong.

**How it was caught:** not by the build failing — locally, everything worked, because the
files existed on disk regardless of git's tracking state. It surfaced only when
`expo-doctor` — a project health-check tool — flagged: *"The android/ directory for local
Expo modules is gitignored, and it should not be."* **A linter caught what a human reviewing
diffs never would have**, because a `git status` on a correctly-`.gitignore`'d file shows
*nothing* — there's no diff to notice being missing.

**The fix:** anchor the pattern — `/android/` (leading slash) instead of `android/` — so it
matches only the repository root, not every `android/` directory at any depth.

**The lesson, stated as a principle:** *an ignore pattern's blast radius is invisible by
default — verify what it actually matches before trusting it, especially in a repo with
nested modules that legitimately need their own `android/`/`ios/`/`build/` directories.*
Run `git check-ignore -v <path>` on any file you're not 100% sure should be excluded, on any
repo, before trusting silence.

---

# Part V — Debugging Startup: A Different Kind of Failure

Book 1's debugging section covered failures **while building** an unfamiliar mobile app.
Here's the other common shape: failures the moment you try to run a repo **you've genuinely
never touched before**, on your own machine, for the first time.

## The five most common first-run failures, and their real cause
| Symptom | Almost always means |
|---|---|
| `command not found: <tool>` | Wrong global tool version, or a tool the README assumes is pre-installed |
| Server starts, then immediately exits, no error | A required env var is missing and the process fail-fasts silently, or crashes before a logger is even configured |
| `ECONNREFUSED` on startup | A dependency (database, Redis, another local service) isn't running — check the README's "prerequisites," not the app's own code |
| `EADDRINUSE` | Something else is already bound to the port — often a previous run of the same app that didn't shut down cleanly |
| Install succeeds, but the app errors on a missing module | Lockfile drift, exactly as in War Story 1 — the manifest and lockfile disagree |

## The procedure
1. Read the **exact** error, not a paraphrase from memory
2. Check the README's prerequisites section — is something assumed to be running that isn't?
3. Diff your `.env` against `.env.example` — is anything genuinely missing, not just present-but-wrong?
4. Check the Node/Python/Go version against `engines`/`.nvmrc`/`go.mod`'s stated version
5. If the manifest and lockfile might disagree — reinstall with the frozen/strict flag
   (`pnpm install --frozen-lockfile`) so a mismatch **fails loudly** instead of silently
   resolving something different than what's committed

---

# Part VI — Interview Questions This Skill Actually Gets Tested With

**"Walk me through how you'd approach a 200k-line repo you've never seen, with a bug to fix by
end of day."** — Answer using Book 1's workflow (topic 0) by name: orientation pass first
(README, structure, stack, entry points — minutes, not hours), then trace one concrete
scenario end to end, then go deep only where the trace points.

**"What's the actual difference between `package.json` and `package-lock.json`, and why do
you need both?"** — Manifest states *intent* (ranges); lockfile states *fact* (exact resolved
versions + integrity hashes). Without the lockfile, "works on my machine" isn't a reproducible
claim.

**"You clone a repo and `npm install` fails. Walk me through your first three moves."** —
Read the exact error. Check Node version against `engines`. Check whether the lockfile and
manifest actually agree (a manual edit to one without the other is a common real cause).

**"How do you evaluate whether an unfamiliar repo's architecture is sound, in the first 30
minutes, before you've read any implementation code?"** — Folder structure against Book 1
topic 8 (does the organizing principle match what the system actually needs), presence/
absence of a lockfile, presence of CI actually running tests (not just claiming to in a
README), and whether config/secrets are cleanly separated from code.

**"Tell me about a time an ignore file or config caused a real problem."** — War Story 2
above, told in STAR form: the unanchored `.gitignore` pattern, the silent exclusion of a real
native module, how `expo-doctor` caught it, and the anchoring fix — a genuinely strong,
specific answer, not a generic "I once had a git issue."

---

# Part VII — Common Mistakes (Consolidated)

1. Reading implementation before orientation — no map, wasted depth on the wrong files
2. Trusting a manifest's version range as if it were the resolved version
3. Assuming one organizing principle applies to an entire monorepo
4. Treating an unanchored `.gitignore`/`.easignore` pattern as safe without checking its
   actual blast radius (`git check-ignore -v`)
5. Assuming Docker is present, or required, on every "real" production system
6. Editing a `Makefile` target's body with spaces instead of a literal tab
7. Conflating build success with runtime readiness
8. Retrying the identical fix after identical failure, instead of changing hypothesis
   (War Story 1)

---

# Part VIII — Mental Models (Named, for Recall)

- **The repository is a system's memory of decisions.** Files exist so knowledge doesn't have
  to live only in someone's head.
- **Manifest = contract, lockfile = delivered goods.** One states intent, the other states
  fact — always trust the lockfile for "what's actually running."
- **A Dockerfile is a recipe, an image is the cooked meal, a container is one plate served
  from it.** The recipe can produce many identical plates; that's the whole point.
- **An ignore pattern is a shadow you can't see the edge of** — silence in `git status` where
  there should be a diff is not proof nothing is wrong.
- **CI configs can't lie; READMEs can.** When they disagree, trust the pipeline that actually
  runs.

---

# Part IX — Revision Notes (Fast Recall, Pre-Interview)

- Manifest = ranges + scripts. Lockfile = exact versions + hashes. Both needed for reproducibility.
- `pnpm-lock.yaml` separates `specifier` (asked-for) from resolved version — same split every
  lockfile format encodes differently.
- Liveness ≠ readiness (Book 1) — restated here because it's exactly this kind of config-level
  distinction this book trains you to spot everywhere, not just in health checks.
- Unanchored ignore patterns match at every depth — always anchor root-only entries with `/`.
- Docker's absence is a signal, not a gap, when the deployment targets (Vercel/Render) already
  solve environment parity another way.
- `extends` in `tsconfig.json`, `<parent>` in a Maven POM, a shared base config generally —
  same "shared base + per-package override" shape, different ecosystems.
- When an identical fix produces an identical failure twice, the hypothesis is wrong, not the
  execution.

---

# Part X — The Consolidated Cheat Sheet

```bash
# Orientation
cat README.md
find . -maxdepth 2 -type d | grep -vE "node_modules|\.git|dist|build|\.next"
cat package.json 2>/dev/null | head -25   # or go.mod / Cargo.toml / requirements.txt / pom.xml

# Manifest vs lockfile sanity
git log --oneline -- package-lock.json pnpm-lock.yaml yarn.lock | head   # how often do deps change
pnpm install --frozen-lockfile   # or `npm ci` — fails loudly if manifest/lock disagree

# Ignore-pattern safety
git check-ignore -v <suspicious-path>   # confirms EXACTLY which pattern/file is excluding it

# Config surface
find . -maxdepth 2 -iname "*.config.*" -o -iname ".env*" | grep -v node_modules
cat .github/workflows/*.yml 2>/dev/null

# Entry points
grep -rn "app.listen\|createServer\|uvicorn.run" --include=*.{js,ts,py} -l | grep -v test
cat Dockerfile 2>/dev/null | grep -E "CMD|ENTRYPOINT"

# First-run failure triage
diff .env.example .env 2>/dev/null
cat .nvmrc 2>/dev/null; node --version
```

---

# Part XI — Exercises

1. **The lockfile audit.** In this repo, open `pnpm-lock.yaml` and find one package where the
   `specifier` (what was asked for) and the actual resolved version differ meaningfully — e.g.
   a `^` range that resolved several minor versions above the floor. Explain why that's normal
   and not a bug.
2. **The ignore-pattern audit.** Run `git check-ignore -v` against every file in
   `mobile/modules/mic-service/` in this repo. Confirm none are unexpectedly excluded. Then do
   the same for one other repo you have locally — you may find a real issue.
3. **Draw it cold.** Without looking at Part III, draw this repo's architecture diagram and
   request-flow diagram from memory, using only Parts I and II's techniques on a **fresh**
   read of the manifests. Compare against the diagrams above.
4. **Cross-ecosystem transfer.** Find a public Go, Rust, or Java repository (documentation
   only — you don't need to run it). Using only Part I and Part II's tables, answer all Six
   Questions from Part III for that repo, without reading its implementation code.
5. **Tell War Story 2 as a STAR answer**, out loud, timed to 2 minutes, exactly as you would
   in a behavioral round. This doubles as material for `MOCK_QUESTION_BANK.md`.
