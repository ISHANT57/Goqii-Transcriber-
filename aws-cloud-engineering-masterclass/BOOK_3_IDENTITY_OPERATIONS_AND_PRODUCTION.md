# Cloud Engineering (AWS) Masterclass
## Book 3 — Identity, Operations & Production: IAM, CloudWatch, Secrets Manager, Cost, Architecture

**Cross-references:** least-privilege and the shared-responsibility model are in
`security-engineering-masterclass` Book 1 Part III — this book covers AWS IAM's *specific*
policy mechanics. General secrets-management philosophy (vault/KMS patterns, why `.env` stops
being enough) is in `security-engineering-masterclass` Book 3 Part II. CloudWatch connects to
the Prometheus/Grafana chapter in `devops-engineering-masterclass` Book 3.

---

## Production Story
An engineer, debugging a production issue at 2am, grants their own IAM user full
`AdministratorAccess` "just to unblock this quickly" — intending to revert it after. Three
weeks later, that grant is still there, nobody remembers to remove it, and it's now a real,
standing security liability nobody's actively watching. **This is the single most common real
AWS security failure** — not a sophisticated attack, just permission creep from convenience,
never walked back — and it's exactly what this book's Part I is built to prevent structurally.

---

# Part I — IAM: Policies, Roles, and the Real Mechanics

## The core building blocks
- **User** — a human identity, with long-lived credentials
- **Role** — an identity **assumed temporarily**, with short-lived credentials — critically,
  *not* tied to a specific person, meant to be assumed by a service or a human for a bounded
  task
- **Policy** — a JSON document explicitly listing allowed (or denied) actions on specific
  resources — the actual, granular unit of permission

```json
{
  "Effect": "Allow",
  "Action": ["s3:GetObject"],
  "Resource": "arn:aws:s3:::session-audio-bucket/*"
}
```
**This is least-privilege made concrete** — this policy grants exactly one action
(`GetObject` — read, not write or delete), on exactly one bucket, nothing broader. The
Production Story's mistake is the direct opposite: `AdministratorAccess` grants *every* action
on *every* resource, the least-privilege principle violated as completely as an IAM policy can be.

## Roles over long-lived user credentials — the real, structural fix
**Instance roles / service roles** let an EC2 instance, a Lambda function, or an ECS task
**assume a role automatically**, with credentials that rotate and expire on their own — no
long-lived access key ever needs to exist on the instance at all. This is the AWS-native
version of `security-engineering-masterclass` Book 1's `GOOGLE_APPLICATION_CREDENTIALS`
service-account discussion — a scoped, non-human identity, structurally safer than a shared,
long-lived key.

## Common mistakes
- **Granting broad permissions "temporarily" and never revoking them** — the Production
  Story, and the single most common real-world IAM failure, not a sophisticated exploit.
- **Using long-lived access keys on an EC2 instance** instead of an instance role — a real,
  avoidable long-lived-credential exposure when a temporary, auto-rotating role would do the
  identical job more safely.
- **Writing an overly broad policy** (`"Resource": "*"`) out of convenience instead of scoping
  to the specific ARN actually needed — exactly the least-privilege violation this whole
  documentation set keeps returning to, at every layer.

## Mental model
**A User is a permanent employee badge. A Role is a visitor badge that expires automatically at
the end of the day, printed fresh each time someone needs it — vastly safer to hand out
liberally, because it can't be forgotten and left active.**

## Cheat sheet
```
User → long-lived human identity. Role → temporary, assumable, auto-expiring credentials.
Policy → the actual granular permission grant — scope to the specific action + specific resource
Instance/service roles → NO long-lived key ever needed on the instance itself
```

## Exercise
Write the IAM policy for a hypothetical Lambda function that only needs to read from one
specific S3 bucket and write to one specific DynamoDB table — scope both `Resource` fields as
narrowly as the Production Story's `AdministratorAccess` mistake demonstrates NOT doing.

---

# Part II — CloudWatch, Secrets Manager, Systems Manager

## CloudWatch — the bridge, not a rebuild
Full observability philosophy (the three pillars, PromQL-style querying) is in
`devops-engineering-masterclass` Book 3. **CloudWatch is AWS's native version of the same
job** — Logs (structured log aggregation, directly comparable to this repo's own
`AsyncLocalStorage`-based logger feeding into a hosted aggregator, per
`PRODUCTION_OPERATIONS_MASTERY.md`'s own "when this stops being enough" note), Metrics
(counters/gauges, the same types already covered for Prometheus), and Alarms (the same
sustained-duration-required alerting principle from `devops-engineering-masterclass` Book 3 —
CloudWatch Alarms support the identical "must breach for N consecutive periods" configuration
to avoid the alert-fatigue failure mode already covered there).

## Secrets Manager — the bridge, not a rebuild
Full secrets-management philosophy (why `.env` stops being enough, what a KMS-style manager
adds) is in `security-engineering-masterclass` Book 3 Part II. **AWS Secrets Manager is a
concrete instance of exactly that pattern** — automatic rotation on a schedule (directly
solving Book 1 of this series' Part I key-rotation principle, without hand-building rotation
logic), fine-grained IAM-integrated access policies (this book's own Part I, applied to secret
access specifically), and native integration with RDS for automatic database-credential
rotation with zero application-code changes required.

## Systems Manager — the operational glue, genuinely new here
**Parameter Store** (a simpler, free sibling to Secrets Manager — for configuration values that
aren't secrets, or lower-stakes secrets not needing full rotation) and **Session Manager** (
shell access to an EC2 instance **without opening an SSH port at all** — connecting through
AWS's own control plane instead, meaning no inbound port needs to exist on the instance's
security group for admin access, a genuine, structural attack-surface reduction over
traditional SSH).

## Common mistakes
- **Using Secrets Manager for every config value**, including non-sensitive ones — genuine,
  unnecessary cost and complexity; Parameter Store exists specifically for the non-secret case.
- **Opening an SSH port for "just occasional access"** when Session Manager would provide the
  same access with zero open inbound ports — a real, avoidable attack-surface increase.

## Cheat sheet
```
CloudWatch → AWS-native logs/metrics/alarms, same job as Prometheus+Grafana, same alert-fatigue principles apply
Secrets Manager → automatic rotation + IAM-scoped access — a concrete KMS-pattern instance
Parameter Store → the free, non-secret sibling to Secrets Manager
Session Manager → shell access with ZERO open inbound SSH ports — real attack-surface reduction
```

## Exercise
Design the CloudWatch Alarm configuration for a hypothetical AWS-hosted version of this repo's
own job queue depth (per `devops-engineering-masterclass` Book 3's own "job-queue depth" metric
suggestion) — what threshold, what sustained duration, and what would the alarm actually
notify?

---

# Part III — Cost Optimization

## The real, recurring cost levers, not a vague "watch your bill"
- **Right-sizing** — matching instance/resource size to actual measured usage, not a guess —
  the same "measure before optimizing" discipline from `frontend-engineering-masterclass`
  Book 3's performance chapter, applied to infrastructure sizing instead of bundle size.
- **Reserved/Spot capacity** — committing to sustained usage (Reserved Instances, real
  discount for predictable workloads) or accepting interruptible, discounted capacity (Spot,
  right for fault-tolerant batch work that can handle being killed and restarted — directly
  the kind of workload this repo's own idempotent job-processing design, `RESUME_DEFENSE_
  PACK.md` claim 1, would tolerate well if ever migrated to Spot instances).
- **Storage lifecycle policies** — Book 2's S3 storage-class discussion, restated as a direct
  cost lever, not just an architecture decision.
- **Serverless where traffic is genuinely spiky** — Lambda/Fargate's pay-per-use model beats a
  constantly-running EC2 instance specifically when load is irregular, not constant — the
  inverse is also true: a constantly busy workload is often cheaper on reserved, always-on
  compute than perpetually-invoked serverless.

## The single highest-leverage practice
**Tagging every resource** with an owner/project/environment, so cost **attribution** is
possible at all — untagged infrastructure is a real, common reason a cost optimization effort
stalls before it starts: you can't optimize spend you can't first attribute to a specific
team, project, or environment.

## Common mistakes
- **Optimizing costs by guessing** instead of right-sizing from actual measured utilization
  data — the infrastructure-cost version of optimizing code performance without a profile.
- **No resource tagging strategy**, making cost attribution — and therefore any real
  optimization — impossible to even start meaningfully.
- **Reserved capacity for a genuinely unpredictable, spiky workload** — locks in a commitment
  that doesn't match the actual usage pattern, the mirror-image mistake of using expensive
  on-demand pricing for a genuinely steady, predictable workload that Reserved pricing would suit.

## Mental model
**Cloud cost optimization is the same "measure, don't guess" discipline as every performance
chapter in this documentation set — just pointed at your AWS bill instead of a flame graph or
a bundle analyzer.**

## Cheat sheet
```
Right-size from MEASURED usage, not a guess. Reserved → predictable workloads. Spot → fault-tolerant, interruptible.
Storage lifecycle policies → a direct, real cost lever (Book 2)
Tag every resource → cost ATTRIBUTION is the prerequisite for any real optimization effort
```

## Exercise
For a hypothetical AWS migration of this repo's own single-instance API (per
`docs/FUTURE_SCALING.md`'s 1-user tier), argue whether Reserved or on-demand EC2 pricing (or
Fargate Spot) would actually be the cheapest fit, given this repo's real, predictable-but-low
traffic pattern.

---

# Part IV — Production Architecture: A Reference Design

## A hypothetical AWS-hosted version of this repo, synthesizing every prior chapter
```
Route53 (DNS, health-check routing)
   │
CloudFront (CDN for static web assets)  →  S3 (static Next.js build output)
   │
ALB (Layer 7, path-based routing)
   │
ECS Fargate (API containers, in a PRIVATE subnet)
   │         │                    │
   │      RDS Postgres      Secrets Manager (DB credentials, API keys)
   │      (Multi-AZ, PRIVATE subnet)
   │
SQS (job queue — the AWS-native upgrade from this repo's real Postgres queue,
      per FUTURE_SCALING.md's own 10,000-user-tier suggestion)
   │
SNS (fan-out: "note finalized" → analytics, notification service)
   │
CloudWatch (logs, metrics, alarms) + IAM roles scoped per-service throughout
```
**Every arrow in this diagram is a decision this book's four chapters actually justified** —
not a generic reference architecture copied from a tutorial, but this specific repo's own real
components, mapped onto their AWS-native equivalents at each layer this series covered.

## Exercise
Walk this diagram end to end, out loud, exactly as `SYSTEM_DESIGN_WORKBOOK.md` trains — for
each component, state which AWS service it is, which book/chapter in this series justified the
choice, and what this repo's own current (non-AWS) equivalent actually is.

---

# Series Complete
- Book 1 — Compute & Networking
- Book 2 — Storage, Data & Messaging
- **Book 3 (this book)** — Identity, Operations & Production
