# DevOps Engineering Masterclass

**An honest grounding note, upfront, unlike the other three series.** This repo deploys to
**Render and Vercel** — managed platforms — and uses **none** of Kubernetes, Helm, Terraform,
Prometheus, Grafana, OpenTelemetry, or Nginx. That absence is itself a real, defensible
architectural decision (small team, two services, managed platforms solve exactly the
problems this whole stack exists for, at a fraction of the operational cost) — and it's the
opening argument of Book 1. But it means most of this series is marked 🌐 **general
pattern**, not 📍 **this repo**, unlike Frontend/Backend/Supabase where real code carried most
chapters. Treat this series as what it is: broad DevOps literacy for interviews and future
work, not a description of how this specific product is actually run.

**Cross-references:** `GIT_DOCKER_DEVOPS.md` (`interview-material/`) already covers Git
internals, this repo's real CI pipeline, and Docker fundamentals — not repeated here beyond a
pointer. `PRODUCTION_OPERATIONS_MASTERY.md` already covers incident response, `/health` vs
`/ready`, and rollout strategy (canary/blue-green) generally — this series goes deeper on the
*tooling* that implements those ideas at scale (Kubernetes, an ingress controller, Prometheus
alerting) rather than re-explaining the concepts.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Linux, Docker, Kubernetes, Helm](BOOK_1_LINUX_DOCKER_KUBERNETES_HELM.md) | The compute/runtime layer — Kubernetes' `readinessProbe`/`livenessProbe` mapped directly onto this repo's real `/ready`/`/health` split | ~256 lines |
| [Book 2 — Terraform, GitHub Actions, CI/CD](BOOK_2_TERRAFORM_GITHUB_ACTIONS_CICD.md) | IaC, plus matrix builds/reusable workflows/environments — genuinely past what `GIT_DOCKER_DEVOPS.md` covers | ~243 lines |
| [Book 3 — Observability & Traffic Management](BOOK_3_OBSERVABILITY_TRAFFIC_MANAGEMENT.md) | Prometheus/Grafana/OpenTelemetry, Nginx as the real mechanism behind canary/blue-green, synthesized into one progressive-delivery loop | ~321 lines |

**Series complete.**
