# DevOps Engineering Masterclass
## Book 2 — Terraform, GitHub Actions, CI/CD

**Grounding note:** this repo has no Terraform anywhere (Render/Vercel/Supabase are configured
via their own dashboards/CLIs, not IaC) — 🌐 general pattern throughout Part I. GitHub Actions
is real here — `.github/workflows/ci.yml` — and already covered at the step-order level in
`GIT_DOCKER_DEVOPS.md`. **This book goes past that**, into matrix builds, reusable workflows,
environments/secrets, and caching — genuinely new territory, still real where it can be.

---

## Production Story
A startup manually clicks through AWS's console to provision a database, a load balancer, and
three servers. Six months later, they need to replicate the exact same setup in a second
region for disaster recovery — and nobody can remember every setting that was clicked, in what
order, six months ago. **This is precisely the failure mode Terraform exists to prevent**:
infrastructure described in files, versioned in git, reproducible by running the same command
twice, in any region, forever.

## The Business Problem
Manually-provisioned infrastructure is a single point of institutional memory failure — it
exists correctly only as long as the person who clicked the buttons remembers exactly what
they did, or nobody ever needs to reproduce it. Infrastructure as Code turns that tribal
knowledge into a reviewable, versioned artifact — the same argument for why application code
lives in git instead of a developer's memory, applied one layer down.

---

# Part I — Terraform: Infrastructure as Code

## HCL — the language, briefly
```hcl
resource "aws_instance" "api_server" {
  ami           = "ami-0abcdef1234567890"
  instance_type = "t3.medium"
  tags = { Name = "gooqi-api" }
}

resource "aws_db_instance" "postgres" {
  engine         = "postgres"
  instance_class = "db.t3.micro"
  allocated_storage = 20
}
```
A `resource` block declares a desired piece of infrastructure — **the same declarative
philosophy as a Kubernetes manifest** (Book 1): you describe the end state, Terraform figures
out the actions needed to get there, not a script of imperative commands to run in order.

## `plan` and `apply` — the safety mechanism that makes this trustworthy
```bash
terraform plan    # shows EXACTLY what would change, without changing anything
terraform apply    # actually applies it, after you review the plan
```
**`terraform plan` is the single most important safety feature in this entire tool** — before
any real infrastructure changes, you see a diff: what gets created, modified, or **destroyed**
— catching a mistake (an accidental resource deletion from a bad edit) before it happens,
rather than discovering it after the fact.

## State — the part that trips up every team at least once
Terraform tracks what it *believes* currently exists in a **state file** — this is how it
computes the diff for `plan`. **The real, common failure mode:** state drift — someone
manually changes a resource in the cloud console (exactly the Production Story this section
opened with), and Terraform's state file no longer matches reality, producing a confusing plan
that wants to "fix" a change that was actually intentional. **Remote state** (stored in S3, or
Terraform Cloud, with **locking**) solves the team-scale version of this problem: two engineers
running `apply` simultaneously against the same local state file would corrupt it; a lock
ensures only one `apply` runs at a time against shared infrastructure.

## Modules — the same composition instinct, again
```hcl
module "api" {
  source = "./modules/service"
  name = "gooqi-api"
  replicas = 3
}
```
A reusable, parameterized unit — directly the same instinct as a Helm chart (Book 1) or this
repo's own `tsconfig.base.json` inheritance — write the shape once, parameterize the
differences per environment.

## Common mistakes
- **Manually changing cloud resources Terraform manages** ("just this once, quickly") —
  guarantees state drift and a confusing next `plan`.
- **Not using remote state with locking on a team** — a genuinely common cause of corrupted
  state and infrastructure that silently diverges between team members' local runs.
- **Running `apply` without reading the `plan` output first** — the safety mechanism only
  works if someone actually looks at it before confirming.

## Mental model
**Terraform's state file is its memory of what it built. `terraform plan` is it double-checking
that memory against reality before touching anything again — trust the plan output the way
you'd trust a diff before merging code, because that's functionally what it is.**

## Cheat sheet
```
resource block → declarative desired state (same philosophy as Kubernetes)
terraform plan → shows the diff, changes NOTHING — always read this before apply
terraform apply → actually applies the plan
State drift → manual changes outside Terraform desyncing its record of reality
Remote state + locking → required for any team-scale usage
```

## Exercises
1. Sketch (HCL, no need to run it) a Terraform resource block for a managed Postgres instance
   equivalent to what Supabase provides for this repo — what parameters would matter most?
2. Explain precisely why `terraform plan` output showing an unexpected "destroy" on a resource
   you didn't intend to touch is a critical signal to stop and investigate, not proceed past.

---

# Part II — GitHub Actions, Beyond the Basics

> `GIT_DOCKER_DEVOPS.md` already covers this repo's real `ci.yml` step order (lint → typecheck
> → test → build) and `concurrency: cancel-in-progress`. This section goes further.

## Matrix builds — testing across a real combinatorial surface
```yaml
strategy:
  matrix:
    node-version: [18, 20, 22]
    os: [ubuntu-latest, windows-latest]
```
Runs the **entire job** once per combination — 6 parallel runs here, not one. **Why this
matters beyond "more thorough testing":** this repo's own `engines: { node: ">=20.0.0" }`
(`package.json`) is a *claim* — a matrix build across Node versions is what actually *verifies*
that claim rather than trusting it as documentation. A codebase claiming broad compatibility
without a matrix build testing that range is making an unverified assertion.

## Reusable workflows and composite actions — the DRY instinct at the pipeline level
```yaml
# .github/workflows/reusable-deploy.yml
on: { workflow_call: { inputs: { environment: { type: string } } } }
jobs:
  deploy:
    steps: [ ... ]
---
# calling workflow
jobs:
  deploy-staging:
    uses: ./.github/workflows/reusable-deploy.yml
    with: { environment: staging }
```
The exact same "shared base + per-call parameters" pattern seen repeatedly across this whole
documentation set (Terraform modules, Helm charts, `tsconfig` inheritance) — applied here to
CI pipeline definitions themselves, so a deploy pipeline for staging and production isn't two
independently-drifting copies of near-identical YAML.

## Environments, secrets, and required reviewers — the real production gate
GitHub Environments let you scope secrets to a specific environment (a production database URL
only accessible to the `production` environment's jobs, never staging's) and add **required
reviewers** — a human must manually approve before a job targeting `production` actually runs.
**This is a real, concrete implementation of a deployment gate** — the CI/CD equivalent of a
required PR review, but for the deploy action itself, not just the code change.

## Caching — beyond what Turborepo's own cache already does
`actions/cache` caches arbitrary paths (`node_modules`, a language's build cache) **across CI
runs**, keyed by a hash of the lockfile — a cache hit skips reinstalling dependencies entirely.
**This is a different cache layer than Turborepo's own build cache** (already covered in
`GIT_DOCKER_DEVOPS.md`) — Turborepo caches *build outputs* keyed by source content; this caches
the *dependency install step* keyed by the lockfile. A mature pipeline uses both, since they
solve different, stackable costs.

## Common mistakes
- **A matrix build that only tests the one Node version everyone's laptop happens to run** —
  silently fails to verify the actual compatibility range the manifest claims.
- **Duplicating near-identical workflow YAML across staging/production** instead of a reusable
  workflow — the classic copy-paste drift risk, at the CI-pipeline layer.
- **Production secrets accessible to a workflow triggered by a PR from a fork** — a genuine
  security risk; GitHub's own environment protection rules exist specifically to prevent an
  external contributor's PR from exfiltrating production secrets via a modified workflow file.
- **Caching without a correct cache key** — a cache keyed too broadly (same key regardless of
  lockfile changes) serves stale dependencies; too narrowly, and you never get a cache hit at all.

## Mental model
**A GitHub Actions workflow is source code for your delivery process — it deserves the same
DRY instincts, the same review discipline, and the same "don't trust an unverified claim"
skepticism (matrix builds vs manifest claims) as the application code it deploys.**

## Cheat sheet
```
matrix strategy → verifies compatibility claims across real combinations, doesn't just assume them
Reusable workflows/composite actions → same DRY instinct as Terraform modules / Helm charts
Environments + required reviewers → a real, enforced human gate before production
actions/cache (keyed by lockfile hash) → dependency-install caching, distinct from Turborepo's build cache
```

## Exercises
1. Add a matrix build to this repo's `ci.yml` testing Node 20 and 22 (matching and slightly
   above the `engines` field's stated minimum). Explain what a failure on 22 but not 20 would
   tell you.
2. Sketch a reusable workflow for this repo's deploy step, parameterized by environment, and
   show how staging and production calling workflows would each invoke it differently.

---

# Part III — CI/CD as a Discipline, Not Just Tooling

## The pipeline as a series of increasingly expensive, increasingly confident gates
Restating and extending `GIT_DOCKER_DEVOPS.md`'s "fail fast" discussion: a mature pipeline adds
stages **beyond** lint/typecheck/test/build — a staging deploy, smoke tests against that
staging deploy, then a **gated** production deploy (Part II's required-reviewer environment).
Each stage should be strictly more expensive and strictly more confidence-building than the
one before it — never re-ordering a cheap, high-signal check to run after an expensive one.

## Progressive delivery — the connecting concept to Book 3
CI/CD's endpoint isn't "deployed" — it's "deployed **safely**," which is where blue-green and
canary deployment (`PRODUCTION_OPERATIONS_MASTERY.md`'s rollout-strategy section, deepened with
real tooling in Book 3) plug directly into the end of this pipeline. A pipeline that ends at
"the new version is live for 100% of traffic instantly" has skipped the actual hard, valuable
part of continuous delivery.

## Common mistakes
- **Treating "CI passes" and "safe to deploy" as the same claim.** CI verifies the code is
  correct in isolation; it says nothing about how the *rollout itself* behaves under real
  production traffic — that's what progressive delivery strategies exist to de-risk separately.
- **No smoke test against a real staging deploy** — a build that compiles and passes unit
  tests can still fail to actually boot correctly against real staging infrastructure; skipping
  this stage means the pipeline's first real-environment signal is production itself.

## Mental model
**CI answers "is this code correct?" CD answers "can we get this code live without hurting
anyone if it's wrong anyway?" — they're different questions, and a pipeline that only answers
the first one is half a pipeline.**

## Cheat sheet
```
lint/typecheck/test/build → cheap, in increasing cost order (GIT_DOCKER_DEVOPS.md)
staging deploy + smoke test → the first REAL-environment signal, before production
production deploy, gated → a human-approved, environment-scoped final step
Progressive delivery (canary/blue-green) → CD's actual hard part, covered in depth in Book 3
```

## Exercise
Design the full pipeline (stage by stage) you'd add on top of this repo's existing `ci.yml` to
reach genuine continuous delivery — name every new stage and what confidence it adds that the
previous stage didn't already provide.

---

# Series Roadmap
- Book 1 — Linux, Docker, Kubernetes, Helm
- **Book 2 (this book)** — Terraform, GitHub Actions, CI/CD
- **Book 3** — Observability & Traffic Management
