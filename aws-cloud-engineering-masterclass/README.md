# Cloud Engineering (AWS) Masterclass

**Fully honest grounding note — this repo has zero AWS usage.** It deploys to Render (API),
Vercel (web), and Supabase (database/auth/storage) — confirmed by search, same as
`devops-engineering-masterclass`'s Kubernetes/Terraform sections. **Every service in this
series is 🌐 general pattern.** This is genuinely different from Volume 16's situation, though
— AWS's specific 21-service catalog isn't covered anywhere else in this documentation set, only
the *provider-agnostic concepts* underneath some of it.

**Cross-references, where a concept already has real depth elsewhere:** EKS is AWS-managed
Kubernetes — mechanics are in `devops-engineering-masterclass` Book 1, not repeated. IAM's
least-privilege principle is in `security-engineering-masterclass` Book 1 Part III — this
series covers AWS IAM's *specific* policy/role mechanics instead. SQS/SNS/EventBridge connect
to the message-queue concepts already covered generally in
`system-design-engineering-masterclass` and `backend-engineering-masterclass`. CloudWatch
connects to the Prometheus/Grafana chapter in `devops-engineering-masterclass` Book 3 — same
underlying job, AWS-native tooling instead.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Compute & Networking](BOOK_1_COMPUTE_AND_NETWORKING.md) | EC2/ECS/EKS/Lambda as an operational-ownership spectrum, API Gateway, VPC/Route53/ELB | ~175 lines |
| [Book 2 — Storage, Data & Messaging](BOOK_2_STORAGE_DATA_AND_MESSAGING.md) | S3/CloudFront, RDS vs DynamoDB access-pattern design, SNS/SQS/EventBridge fan-out solving a real coupling problem | ~188 lines |
| [Book 3 — Identity, Operations & Production](BOOK_3_IDENTITY_OPERATIONS_AND_PRODUCTION.md) | IAM policy mechanics, CloudWatch/Secrets Manager/Systems Manager, cost optimization, a full reference architecture mapping this repo onto AWS | ~222 lines |

**Series complete.**
