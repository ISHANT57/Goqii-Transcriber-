# DevOps Engineering Masterclass
## Book 1 — Linux, Docker, Kubernetes, Helm

**Grounding note:** this repo runs on Render (a managed platform) and has no Dockerfile, no
Kubernetes manifests, no Helm charts — confirmed by search. Docker fundamentals are covered in
`GIT_DOCKER_DEVOPS.md`; not repeated here. Everything in this book is 🌐 **general pattern** —
real, standard, widely-documented practice, not a claim about this specific product.

---

## Production Story
A team runs three services, each with its own scaling needs, on a single Docker host. One
service gets popular; they need five copies of it, load-balanced, with zero downtime during
deploys, automatic restart on crash, and automatic redistribution if the underlying machine
dies. **Manually running `docker run` five times and hand-wiring a load balancer is exactly
the problem Kubernetes exists to solve** — not because Docker is insufficient for running one
container, but because *operating a fleet* of containers, reliably, at scale, is a genuinely
different problem than running one.

## The Business Problem
This entire book is about a real cost/complexity tradeoff, stated honestly: Kubernetes buys
you self-healing, declarative infrastructure, and portability across cloud providers — at the
cost of a real learning curve and operational overhead that a two-person team running two
services (this repo's actual situation) would be paying for entirely unused capacity. **Render
and Vercel are, functionally, "Kubernetes with the complexity hidden"** — someone else runs
the orchestrator, you just describe what you want deployed. Understanding the layer they hide
is what this book teaches, precisely so you can recognize when a team has genuinely outgrown
that hiding.

## Why Learn This If This Repo Doesn't Use It
Two honest reasons: interview signal (most engineering roles above entry-level expect
Kubernetes literacy, regardless of your last job's stack), and a real future decision point —
this repo's own honest scaling ceiling (`PRODUCTION_OPERATIONS_MASTERY.md`'s discussion of
what breaks past one instance) is *exactly* the point at which a team would start evaluating
whether managed-platform simplicity is still worth its own ceiling, or whether Kubernetes'
complexity has started paying for itself.

---

# Part I — Linux Fundamentals for a Working DevOps Engineer

## Why this is still the actual substrate
Every container, every Kubernetes node, every CI runner is, underneath, a Linux machine.
Docker doesn't virtualize a new OS — it uses Linux kernel features (namespaces, cgroups)
directly (`codebase-reverse-engineering-series/BOOK_2`'s container-vs-VM section). Not knowing
basic Linux operation means debugging blind the moment something goes wrong inside a container
or on a CI runner.

## The commands that actually get used daily
```bash
ps aux | grep node          # what's running, and its PID
top / htop                  # live CPU/memory usage per process
df -h                        # disk space per filesystem
free -h                       # memory usage
journalctl -u myservice -f    # tail a systemd service's logs, live
lsof -i :3000                  # what process is bound to port 3000
kill -9 <pid>                   # force-terminate a stuck process
chmod +x script.sh               # make a script executable
```

## Processes, signals, and graceful shutdown — the concept that matters most in containers
A process receives **signals** — `SIGTERM` (please stop, cleanly) and `SIGKILL` (stop now, no
choice, cannot be caught or ignored). **This distinction is directly why a well-behaved
containerized app matters**: Kubernetes sends `SIGTERM` when stopping a pod, waits a grace
period (default 30s), then sends `SIGKILL` if the process hasn't exited. An app that doesn't
handle `SIGTERM` (finish in-flight requests, close DB connections cleanly) gets forcibly killed
mid-request every single deploy — a real, common source of dropped requests during rollouts
that has nothing to do with Kubernetes itself and everything to do with the app ignoring a
signal it was given time to respond to.

```js
process.on("SIGTERM", async () => {
  server.close(() => process.exit(0)); // stop accepting new connections, finish existing ones
});
```

## File permissions, briefly
`rwxr-xr-x` — three groups (owner/group/other), each with read/write/execute. `chmod 755` sets
exactly that. The practical DevOps-relevant case: a script that "works when I run it" but fails
in CI because it was never marked executable (`chmod +x`) before being committed — a genuinely
common, easy-to-miss real bug.

## Common mistakes
- **Ignoring `SIGTERM`** in a containerized app — the single most common cause of dropped
  requests during a rolling deploy, and invisible until you actually watch a deploy happen
  under real traffic.
- **Not knowing basic process/port debugging commands** (`lsof -i`, `ps aux`) — genuinely
  slows down every "why won't this start" investigation.

## Mental model
**A container is a process, wearing a Linux kernel's isolation features as a costume.**
Everything you know about process signals, exit codes, and file permissions still applies
inside it — the costume changes what the process can *see*, not the fundamental rules it plays by.

## Cheat sheet
```
ps aux, top, lsof -i :PORT → what's running, using what resources, bound to what port
SIGTERM → graceful stop request, catchable. SIGKILL → immediate, uncatchable.
Handle SIGTERM in any long-running service — or lose in-flight requests on every deploy.
chmod +x → the fix for "works locally, fails in CI" on a script
```

## Exercises
1. Add a `SIGTERM` handler to any long-running Node process you have access to. Send it
   `SIGTERM` manually (`kill -TERM <pid>`) and confirm it shuts down cleanly instead of
   abruptly.
2. Find a script anywhere in a repo you have access to that's invoked directly (`./script.sh`).
   Confirm it's marked executable, and explain what error a non-executable version would throw.

---

# Part II — Kubernetes: The Orchestration Layer

## The core objects, and why each exists
| Object | What it solves |
|---|---|
| **Pod** | The smallest deployable unit — one or more tightly-coupled containers sharing network/storage. Usually one container per pod in practice. |
| **Deployment** | Declares "I want N replicas of this pod running" and manages rolling updates between versions |
| **Service** | A stable network identity/IP for a set of pods, even as individual pods are replaced (pods are ephemeral; a Service is not) |
| **Ingress** | Routes external HTTP traffic into Services, based on host/path rules — the cluster's front door |
| **ConfigMap / Secret** | Externalized configuration and sensitive values, injected into pods — Kubernetes' version of this repo's own `.env` discipline |

## The reconciliation loop — the actual mechanism underneath "self-healing"
You don't tell Kubernetes "start a container." You declare a **desired state**
(`replicas: 3`) and a controller continuously compares that desired state against the
**actual** cluster state, taking action to close any gap — a pod crashes, actual replicas
drops to 2, the controller notices and starts a new one, without you doing anything. **This
declarative model, not any specific feature, is Kubernetes' actual core idea** — everything
else (scaling, rolling updates, self-healing) is a consequence of this one reconciliation loop
applied to different kinds of desired state.

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: gooqi-api }
spec:
  replicas: 3
  template:
    spec:
      containers:
      - name: api
        image: gooqi-api:1.4.2
        readinessProbe: { httpGet: { path: /ready, port: 4000 } }
        livenessProbe: { httpGet: { path: /health, port: 4000 } }
```
**`readinessProbe`/`livenessProbe` map directly onto this repo's own real `/ready` vs
`/health` split** (`PRODUCTION_OPERATIONS_MASTERY.md`) — Kubernetes didn't invent this
distinction; it's the same liveness/readiness concept, just with a native place to configure
it. A pod failing its readiness probe is removed from a Service's load-balancing rotation
(no traffic sent) without being restarted; a pod failing its liveness probe gets **killed and
restarted** — exactly matching what each endpoint is supposed to mean.

## Horizontal Pod Autoscaling — scaling as reconciliation too
An HPA is just another reconciliation loop: watch a metric (CPU %, or a custom metric via
Prometheus, Book 3), compare against a target, adjust `replicas` up or down. **The same core
idea from the table above, applied to the number 3 itself instead of a fixed value.**

## Common mistakes
- **No readiness probe at all** — Kubernetes sends traffic to a pod the instant its container
  starts, even if the app inside hasn't finished booting (loading config, connecting to a
  database) — a real source of failed requests during every rollout without one.
- **Setting liveness and readiness probes to the exact same endpoint** — reproduces the exact
  restart-storm failure mode `PRODUCTION_OPERATIONS_MASTERY.md` already warns about: a
  transient dependency outage causes Kubernetes to kill and restart every pod, when only
  traffic routing should have paused.
- **Treating Kubernetes as "just where containers run"** rather than understanding the
  reconciliation model — leads to fighting the system by making one-off manual changes that
  get silently reverted the next time the controller reconciles.

## Mental model
**You don't drive Kubernetes — you write down what world you want to exist, and a tireless
worker keeps nudging reality toward that description, forever, without you watching.**

## Cheat sheet
```
Pod → smallest unit. Deployment → desired replica count + rollout strategy.
Service → stable identity for ephemeral pods. Ingress → external traffic routing in.
readinessProbe → controls TRAFFIC routing (map to this repo's /ready)
livenessProbe → controls RESTART decisions (map to this repo's /health)
HPA → the reconciliation loop, applied to replica count itself
```

## Exercises
1. Write a Deployment manifest for this repo's real API, using its actual `/health` and
   `/ready` endpoints for the two probes. Justify each probe's `initialDelaySeconds`.
2. Explain, precisely, what happens to a pod that fails ONLY its readiness probe (not
   liveness) for 10 minutes straight — does it get restarted? Does it keep receiving traffic?

---

# Part III — Helm: Templated, Versioned Kubernetes Releases

## Why it exists — raw YAML's actual scaling problem
A real application's Kubernetes config is a Deployment, a Service, an Ingress, a ConfigMap,
maybe a Secret — 4-5 files, each needing environment-specific values (image tag, replica
count, domain) hand-edited per deploy to staging vs production. Helm templates these files
once, with a `values.yaml` per environment supplying the differences — the same "shared base +
per-environment override" pattern already seen twice in this whole documentation set
(`tsconfig.json`'s `extends`, Maven's `<parent>` POM, per
`codebase-reverse-engineering-series/BOOK_2`).

```yaml
# templates/deployment.yaml
spec:
  replicas: {{ .Values.replicaCount }}
  template:
    spec:
      containers:
      - image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
```
```yaml
# values-production.yaml
replicaCount: 5
image: { repository: gooqi-api, tag: "1.4.2" }
```

## A "chart" as a versioned, shareable package
A Helm chart bundles templates + default values into a single versioned artifact — installable
with one command (`helm install gooqi ./chart -f values-production.yaml`), upgradeable
(`helm upgrade`), and **rollback-able to a previous release** (`helm rollback gooqi 3`) — Helm
tracks release history as first-class, directly connecting to
`PRODUCTION_OPERATIONS_MASTERY.md`'s rollback-strategy discussion: this is the concrete
mechanism a Kubernetes-based deploy would use for "revert the deploy."

## Common mistakes
- **Hardcoding environment-specific values directly in templates** instead of `values.yaml` —
  defeats the entire point, and reproduces exactly the "hand-edit per deploy" problem Helm
  exists to solve.
- **Not versioning chart releases meaningfully** — `helm rollback` is only as useful as your
  discipline in tracking what each release number actually corresponds to.

## Mental model
**A Helm chart is to a Kubernetes deployment what `tsconfig.base.json` + `extends` is to this
repo's own monorepo config** — one shared template, environment-specific values layered on
top, so the *shape* of the deployment can never silently drift between environments even as
the specific numbers (replicas, image tag) legitimately differ.

## Cheat sheet
```
Chart → a versioned, templated bundle of Kubernetes manifests
values.yaml (per environment) → the differences layered onto the shared template
helm install / upgrade / rollback → the full deploy lifecycle, with real release history
```

## Exercise
Take the Deployment manifest you wrote in Part II's exercise. Templatize it — replace the
image tag and replica count with Helm template variables, and write a `values-staging.yaml`
and `values-production.yaml` that would produce genuinely different deployments from the same
template.

---

# Series Roadmap
- **Book 1 (this book)** — Linux, Docker, Kubernetes, Helm
- **Book 2** — Terraform, GitHub Actions, CI/CD
- **Book 3** — Observability & Traffic Management
