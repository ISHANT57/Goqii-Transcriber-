# Cloud Engineering (AWS) Masterclass
## Book 1 — Compute & Networking: EC2, ECS, EKS, Lambda, API Gateway, VPC, Route53, ELB

**Grounding note:** 🌐 general pattern throughout — this repo runs on Render/Vercel, not AWS.
EKS's Kubernetes mechanics are covered in `devops-engineering-masterclass` Book 1 — not
repeated here beyond how EKS specifically packages them.

---

## Production Story
A team picks EC2 for a new service "because that's what AWS is." Three months later they're
hand-managing OS patches, scaling groups, load balancer health checks, and deployment
scripts — work a managed service would have handled for them. **The actual skill in this book
isn't knowing 8 compute/networking options exist — it's knowing which one matches how much
operational control a given team actually wants to own**, restated as AWS's specific service
catalog instead of the abstract minimalist-vs-opinionated tradeoff this whole documentation
set keeps returning to.

---

# Part I — The Compute Spectrum: EC2 → ECS → EKS → Lambda

## The real axis — how much undifferentiated ops work you're signing up for
| Service | You manage | AWS manages |
|---|---|---|
| **EC2** | OS, patching, scaling, networking config, the actual server | The physical hardware, hypervisor |
| **ECS** (Elastic Container Service) | Container definitions, task/service config | Scheduling containers onto instances (or serverless via Fargate), health checks, restarts |
| **EKS** (Elastic Kubernetes Service) | Kubernetes manifests — exactly `devops-engineering-masterclass` Book 1's Deployment/Service/Ingress objects | The Kubernetes control plane itself (etcd, API server) — the hardest part of running Kubernetes yourself |
| **Lambda** | Just your function code | Literally everything else — no server concept at all |

**This is the same "how much structure do you want enforced for you" spectrum from
`backend-engineering-masterclass`'s Express-vs-NestJS discussion, now at the infrastructure
layer instead of the application-framework layer** — EC2 is Express-level minimal (you build
everything); Lambda is the most opinionated, structure-imposed end.

## EKS specifically — AWS packaging what Book 1 of DevOps already taught
EKS's entire value proposition is removing the hardest operational piece of self-hosted
Kubernetes — running and securing the **control plane** (etcd, the API server) — while every
concept from `devops-engineering-masterclass` Book 1 (Pods, Deployments, Services, the
reconciliation loop, readiness/liveness probes) applies **identically** on top of it. **Nothing
new to learn about Kubernetes itself here** — EKS is "who operates the control plane,"
not a different Kubernetes.

## Lambda — the actual constraints, not just "serverless is great"
Real limits worth knowing: a maximum execution duration (historically 15 minutes), cold starts
(a fresh invocation after idle can add real latency — directly the same cold-start concern
this repo's own free-tier Render deployment already deals with), and **no persistent local
state between invocations** — anything needing to survive across calls must live in an
external store (DynamoDB, S3, a database), never in memory.

## Common mistakes
- **Choosing EC2 by default "because it's the most well-known"** — signs a team up for real,
  ongoing operational work (patching, scaling config) that ECS/EKS/Lambda would have handled.
- **Choosing Lambda for a genuinely long-running task** — directly hits the execution-duration
  ceiling; this repo's own long-running ASR/LLM job processing (`RESUME_DEFENSE_PACK.md` claim
  1) is a real example of a workload Lambda's duration limit would make a poor fit for.
- **Assuming EKS teaches you something different from Kubernetes itself** — it doesn't; the
  actual manifests and objects are identical to `devops-engineering-masterclass` Book 1.

## Mental model
**EC2 is renting an empty apartment and furnishing it yourself. ECS is a furnished apartment
where you still handle your own maintenance requests. EKS is the same furnished apartment, but
AWS also handles the building's own utilities (the control plane). Lambda is a hotel room —
you show up, use it, and leave; nothing about the room is yours to manage at all.**

## Cheat sheet
```
EC2 → full control, full operational burden (OS, patching, scaling)
ECS → container scheduling handled for you; Fargate = no instances to manage at all
EKS → real Kubernetes, AWS runs the control plane — same manifests as devops-engineering-masterclass Book 1
Lambda → zero server concept, real duration limits, no state persists between invocations
```

## Exercise
For this repo's own real architecture (a long-running Express API, a Postgres-backed job
queue), argue which AWS compute option would fit best if it were migrated from Render — and
name specifically which option would be the WRONG fit and why, given the job queue's
long-running, stateful nature.

---

# Part II — API Gateway

## What it actually adds in front of Lambda/ECS/EC2
A managed entry point handling request routing, authentication/authorization (integrating with
IAM or a custom authorizer), rate limiting, and request/response transformation — **the AWS-
native equivalent of this repo's own Express middleware chain**
(`backend-engineering-masterclass` Book 1) — `helmet()`, CORS config, and `requireAuth` all
have a direct API Gateway analogue, just configured declaratively instead of as middleware
functions in code.

## The real reason it pairs specifically with Lambda
Lambda has no built-in HTTP listener — API Gateway is what actually turns an HTTP request into
a Lambda invocation, translating the request into the event payload a Lambda function receives.
Without it, a Lambda function has no way to be reached by a normal HTTP client at all.

## Common mistakes
- **Not using API Gateway's built-in rate limiting**, hand-rolling it inside every Lambda
  function instead — reinventing what the managed layer already provides for free, the same
  "don't hand-roll what the platform already gives you" instinct from earlier books.

## Cheat sheet
```
API Gateway → managed entry point: routing, auth, rate limiting, request/response transformation
Required for Lambda specifically — Lambda has no native HTTP listener of its own
Direct analogue to this repo's own Express middleware chain, configured declaratively instead
```

## Exercise
Design the API Gateway configuration for a hypothetical Lambda-based version of this repo's
`GET /api/sessions/:id` endpoint — what would handle auth (API Gateway's own authorizer vs. a
check inside the Lambda itself), and what would handle rate limiting?

---

# Part III — VPC, Route53, ELB

## VPC (Virtual Private Cloud) — your own private network inside AWS
A logically isolated network you fully control — subnets (public, reachable from the internet;
private, not directly reachable), route tables, and security groups (per-resource firewall
rules). **The real design principle:** a database should live in a **private** subnet, never
directly internet-reachable — only the application layer (in a public subnet, or reached via
a load balancer) should have a path to it, a network-layer enforcement of the same
least-privilege principle from `security-engineering-masterclass` Book 1, now applied to
network topology instead of IAM roles.

## Route53 — DNS as a managed service
AWS's DNS service — beyond basic domain resolution (`CS_FUNDAMENTALS_OS_NETWORKING.md`'s DNS
section), Route53 supports **health-check-based routing** — automatically routing traffic away
from an unhealthy endpoint, and **latency-based routing** — directing a user to whichever
region actually responds fastest for them, real infrastructure-level implementations of the
availability and multi-region concerns `FUTURE_SCALING.md`'s later tiers gesture at.

## ELB (Elastic Load Balancer) — the AWS-managed version of `devops-engineering-masterclass`'s Nginx chapter
Three real variants: **ALB** (Application Load Balancer — Layer 7, HTTP-aware, path/host-based
routing, exactly the weighted-upstream canary mechanism `devops-engineering-masterclass` Book 3
covered via Nginx, now as a managed AWS feature), **NLB** (Network Load Balancer — Layer 4,
lower latency, no HTTP awareness), and the older **CLB** (Classic, largely legacy). **The
practical rule:** ALB for HTTP traffic needing routing intelligence; NLB when raw throughput/
latency matters more than any HTTP-level awareness.

## Common mistakes
- **Placing a database in a public subnet** — the network-layer equivalent of shipping a
  service-role key to a browser bundle (`supabase-engineering-masterclass` Book 1) — a
  structural security failure, not just a misconfiguration.
- **Choosing CLB for a new project** — legacy, genuinely superseded by ALB/NLB for any new
  workload.
- **Not using health-check-based Route53 routing** for a multi-region setup — DNS that doesn't
  know an endpoint is unhealthy keeps sending traffic to it regardless.

## Mental model
**A VPC is your own building inside AWS's larger city — you decide which rooms (subnets) have
windows facing the street (public) and which don't (private). Route53 is the building's
address lookup service. ELB is the building's front desk, directing visitors to the right
floor and refusing to send anyone to a floor that's currently on fire.**

## Cheat sheet
```
VPC → your own isolated network; public subnets face the internet, private subnets don't
Security groups → per-resource firewall rules, the network-layer least-privilege enforcement
Route53 → managed DNS, health-check-based and latency-based routing
ALB (L7, HTTP-aware) vs NLB (L4, raw throughput) vs CLB (legacy, avoid for new projects)
```

## Exercise
Design a VPC layout for a hypothetical AWS-hosted version of this repo — which components go
in public subnets, which in private, and what security-group rules would enforce that the
database is reachable only from the API layer, never directly from the internet.

---

# Series Roadmap
- **Book 1 (this book)** — Compute & Networking
- **Book 2** — Storage, Data & Messaging
- **Book 3** — Identity, Operations & Production
