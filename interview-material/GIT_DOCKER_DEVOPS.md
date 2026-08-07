# Git, Docker & DevOps

**Git and CI are grounded in this repo** — [.github/workflows/ci.yml](../.github/workflows/ci.yml)
is real and quoted below. **Docker is not** — there's no `Dockerfile` anywhere in this repo
(confirmed by search); Docker is CampusAgent's claim, from your resume, unverified here. Treat
that section like `RESUME_DEFENSE_PACK_2.md` — verify before presenting it as lived experience.

---

# 1. Git internals — not just commands

## What a commit actually is
Git's object model has four types, all content-addressed by SHA-1/SHA-256 hash:
- **blob** — file contents (no filename, no metadata — just bytes)
- **tree** — a directory listing: names, modes, and pointers to blobs/other trees
- **commit** — a pointer to one tree, plus parent commit(s), author, message
- **tag** — a named pointer to a commit (annotated tags are their own object; lightweight
  tags are just a ref)

**The consequence that matters:** a branch is nothing but a movable pointer to a commit — a
125-byte file in `.git/refs/heads/`. "Creating a branch" is instant because it's not copying
any files; it's writing one pointer.

## Rebase vs merge — the actual tradeoff, not just "which is cleaner"
- **Merge** creates a new commit with two parents, preserving true history — what actually
  happened, including when you diverged and reconverged. Non-destructive.
- **Rebase** replays your commits on top of a new base, **rewriting their hashes** — produces
  a linear history, but it's a fabricated one; the original commits still exist (dangling)
  until garbage collected.

**The rule that actually matters:** never rebase commits that have been pushed and someone
else might have based work on — rewriting shared history breaks everyone else's tree, since
their branch now diverges from commits that no longer exist under those hashes.

## Recovery tools — the ones that actually save you
- **`reflog`** — a local log of every place `HEAD` has pointed, including commits a `reset
  --hard` just "deleted." Nothing is gone until git's garbage collector actually runs; reflog
  is how you get it back.
- **`bisect`** — binary search over commit history to find which commit introduced a bug: mark
  one commit good, one bad, git checks out the midpoint, you test and mark it, repeat.
  O(log n) commits checked instead of a linear crawl through history.
- **`cherry-pick`** — apply one specific commit's changes onto your current branch, as a new
  commit, without merging the whole branch it came from.

### Follow-up
"You `git reset --hard` and realize you needed that commit. Now what?"
`git reflog`, find the commit's hash from before the reset, `git reset --hard <hash>` or
`git cherry-pick <hash>`. This works because `reset` only moves the branch pointer and the
working directory — it doesn't delete the commit object itself, and reflog remembers where
`HEAD` used to point.

---

# 2. Your actual CI pipeline

```yaml
# .github/workflows/ci.yml
- pnpm install --frozen-lockfile
- pnpm lint
- pnpm typecheck
- pnpm test
- pnpm build
```

**Why this order, specifically:** each step is ordered cheapest-and-most-likely-to-fail
first. Lint catches syntax/style issues in seconds. Typecheck catches type errors before
spending time running tests against code that wouldn't even compile. Tests validate behavior.
Build is the most expensive step, run last, since there's no point compiling code that failed
a cheaper check three steps earlier. **This is "fail fast" as an actual pipeline design
decision, not just a slogan** — be ready to explain *why* the order is that specific order,
not just recite it.

`--frozen-lockfile` refuses to install if `pnpm-lock.yaml` is out of sync with `package.json`
— it fails the build instead of silently resolving different versions than what's committed,
which is exactly the kind of nondeterminism CI exists to catch before it reaches production.

## `concurrency: cancel-in-progress: true`
```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```
If you push twice quickly to the same branch, the first run is **cancelled** rather than both
running to completion. Saves CI minutes and avoids two runs racing to report status on the
same PR — only the latest push's result matters anyway.

### Follow-up
"What's missing from this pipeline that a production-grade one would have?" — good self-aware
answer: no separate deploy step gated on CI passing (deploys appear to be handled by
Vercel/Render's own git integration, outside this workflow); no dependency vulnerability
scanning; no build artifact caching between steps (Turborepo's own cache mitigates some of
this). Volunteering this is the same "confess the gap" instinct as the rest of this prep.

## Monorepo tooling — Turborepo + pnpm workspaces
`pnpm-workspace.yaml` declares which directories are packages in the monorepo; pnpm hoists and
dedupes shared dependencies via symlinks instead of duplicating `node_modules` per package.
**Turborepo adds task orchestration and caching on top**: `turbo run build` knows the
dependency graph between your packages (`apps/web` depends on `packages/shared`) and only
rebuilds what actually changed — a cache hit means the exact same inputs already produced this
output, so it's replayed instead of recomputed.

**Real cost this solves:** without this, every CI run rebuilds and retests the entire monorepo
from scratch, even for a one-line change deep in `packages/shared`. Turborepo's content-hash
based caching is what makes that fast at scale.

---

# 3. Docker — ⚠ unverified, CampusAgent claim only

> Everything below is standard Docker knowledge, not something read from your own
> Dockerfile — there isn't one in this repo. If asked to walk through YOUR Dockerfile, you
> need to have actually opened CampusAgent's and be ready to explain its real content, not
> this generic version.

## Images vs containers vs layers
An **image** is a read-only, layered filesystem snapshot plus metadata (entrypoint, exposed
ports, env). A **container** is a running instance of an image, with a thin writable layer on
top. Each instruction in a Dockerfile (`RUN`, `COPY`, etc.) creates a new **layer**, cached
independently — this is why instruction *order* in a Dockerfile matters for build speed.

```dockerfile
COPY package.json pnpm-lock.yaml ./
RUN pnpm install          # cached unless package.json/lockfile changed
COPY . .                  # invalidates cache on ANY source change — put it AFTER install
```
Put steps least likely to change (dependency install) before steps most likely to change
(copying source code), so a source-only change doesn't force a full dependency reinstall.

## Multi-stage builds
Use one stage with the full build toolchain to compile/build, then copy only the final
artifact into a slim runtime stage — the shipped image doesn't carry your compiler, dev
dependencies, or build cache.
```dockerfile
FROM node:20 AS build
RUN pnpm install && pnpm build

FROM node:20-slim
COPY --from=build /app/dist ./dist
```
**Why this matters concretely:** a smaller final image means faster deploys, a smaller attack
surface (fewer packages that could carry a vulnerability), and lower registry storage cost.

## Container vs VM
A VM virtualizes hardware and runs a **full separate OS kernel** per instance — heavier,
stronger isolation. A container **shares the host's kernel** and isolates via namespaces
(process/network/filesystem view) and cgroups (resource limits) — much lighter weight, faster
to start, slightly weaker isolation boundary than a full VM.

### Follow-up
"When would you still reach for a VM over a container?" — when you need genuinely strong
isolation (multi-tenant untrusted code), a different kernel/OS than the host, or hardware-level
virtualization features containers can't provide.

---

# 4. Environment and deployment concepts

## 12-factor-style config
Secrets and environment-specific values (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`,
provider keys — all real entries in your own
[turbo.json](../turbo.json) `globalEnv`) belong in environment variables, never hardcoded or
committed. Your `turbo.json` declaring them as `globalEnv` is Turborepo's mechanism for
knowing which env vars affect a task's cache key — change one, and Turborepo correctly
invalidates the cache instead of serving a stale build with the old value baked in.

## Blue-green and rolling deploys
**Blue-green** — two full environments; traffic switches atomically from old to new, instant
rollback by switching back. **Rolling** — instances replaced gradually, old and new versions
serve traffic simultaneously during the transition — which is exactly why backward-compatible
API/schema changes matter (a rolling deploy guarantees a window where both versions are live).

## Health checks
An endpoint (often `/health`) a load balancer or orchestrator polls to decide whether an
instance should receive traffic. **A shallow health check that always returns 200 regardless
of actual dependency health is worse than none** — it tells the load balancer to keep routing
traffic to an instance that can't actually serve requests. (This exact failure mode is called
out in your own `docs/PRODUCTION_ENGINEERING.md` — a good, honest thing to cite if it comes
up.)

---

# Exit check

- [ ] Explain what a Git branch actually is, in terms of the object model
- [ ] Recover a commit after `git reset --hard` using reflog, narrated step by step
- [ ] Explain your CI pipeline's step order and why it's ordered that way
- [ ] Explain Docker layer caching and why `COPY package.json` comes before `COPY . .`
- [ ] Explain container vs VM isolation in one paragraph
- [ ] Explain why a naive `/health` endpoint can make an outage worse, not better
