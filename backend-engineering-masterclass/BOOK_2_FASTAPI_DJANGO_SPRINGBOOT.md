# Backend Engineering Masterclass
## Book 2 — FastAPI, Django & Spring Boot: Cross-Language Framework Philosophy

**Cross-reference, not duplication:** `interview-material/PYTHON_FASTAPI_MASTERY.md` already
covers FastAPI in depth — GIL, async/await, decorators, dependency injection, Pydantic. This
book gives FastAPI a brief bridging section only, then spends its real depth on **Django** and
**Spring Boot** — both genuinely uncovered anywhere else in this repo's material — and, more
importantly, on the **philosophical axis** all three frameworks (plus Book 1's Express/NestJS)
sit on: minimalist vs opinionated, and what that tradeoff actually costs and buys at each end.

---

## Production Story
A team inherits a Django app from a contractor. They need to add one new field to a form. In
Django, this is: add the field to the model, run `makemigrations`, add it to the form class,
done — the framework's conventions make the *right* place for each piece of code obvious. The
same team, six months later, inherits a FastAPI microservice from a different contractor with
no established patterns — the same task means first figuring out **where this team decided
validation happens**, because FastAPI never told them where it has to.

## The Business Problem
Framework choice is a bet on **who will maintain this code, and how many of them.** An
opinionated framework (Django, Spring Boot, NestJS) front-loads learning cost and rigidity,
but converges different engineers onto the same patterns automatically. A minimalist one
(FastAPI, Express) is faster to start and more flexible, but every team invents its own
conventions — fine with 3 engineers who talk daily, a real liability with 30 who don't.

## How Senior Engineers Investigate an Unfamiliar Python/Java Backend
1. Identify the framework from the manifest (`fastapi`/`django`/`spring-boot-starter-web` in
   `requirements.txt`/`pyproject.toml`/`pom.xml`) — per
   `codebase-reverse-engineering-series/BOOK_2` Part II.
2. Ask: **is this framework opinionated about file structure, or not?** Django's `app`
   structure (`models.py`, `views.py`, `urls.py` per app) is enforced by convention; a FastAPI
   project's structure is whatever the team decided — check for a `main.py`/`app/` pattern,
   but don't assume it generalizes to the next FastAPI project you see.
3. Find where validation happens — a Pydantic model (FastAPI), a Django Form/Serializer
   (DRF), or a `@Valid` annotation (Spring) — this single question tells you the framework's
   validation philosophy immediately.

---

# Part I — FastAPI: The Bridge Section

Full depth is in `interview-material/PYTHON_FASTAPI_MASTERY.md` — read that for GIL behavior,
`async def` vs `def` routes, `Depends()` injection, and Pydantic validation flow.

**What this book adds:** FastAPI sits at the **minimalist** end of the Python framework
spectrum — closer in philosophy to Express than to Django. It gives you routing, validation,
and DI — and nothing else opinionated. No enforced project structure, no built-in ORM, no
admin panel. This is a deliberate design choice (FastAPI's own philosophy: be a thin, fast,
type-safe layer, let you choose everything else) — contrast this explicitly against Django
below, which chose the opposite answer to nearly every one of those same questions.

---

# Part II — Django: Batteries Included, By Design

## The MVT pattern (Django's own naming for MVC)
- **Model** — the ORM layer; a Python class maps directly to a database table
- **View** — despite the name, this is Django's *controller* — handles a request, returns a
  response (often by delegating to a Template)
- **Template** — the presentation layer (server-rendered HTML, Django's own templating
  language) — less relevant for an API-only backend, still core to Django's original design
  target (full server-rendered web apps)

## The Django ORM — contrast with this repo's own raw-SQL choice
```python
class Session(models.Model):
    doctor = models.ForeignKey(Doctor, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

Session.objects.filter(doctor=doctor, created_at__gte=last_week)
```
**Directly comparable to `DATA_LAYER_MASTERY.md`'s Prisma/Drizzle/raw-SQL comparison** — Django's
ORM is closer to Prisma's philosophy (schema-first, migrations auto-generated from model
changes via `makemigrations`) than to this repo's own raw Supabase-query-builder approach. The
same tradeoff applies: less SQL to hand-write, more abstraction between you and the actual
query the ORM generates — worth knowing `.explain()` exists on a Django queryset for exactly
the moment you need to see the real SQL underneath, the same instinct `EXPLAIN ANALYZE`
teaches for raw SQL (`BACKEND_FUNDAMENTALS.md` §4.1).

## Middleware — Django's explicit, ordered stack
```python
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    ...
]
```
**Structurally identical in concept to this repo's own Express middleware chain (Book 1, Part
II)** — an ordered list, each layer wrapping the next, request flowing down and response
flowing back up. The difference is **where it's declared**: Django enforces one explicit,
centralized list in settings; Express lets you register middleware anywhere in your entry
file, in whatever order you wrote it. Same mechanism, different level of enforced visibility.

## The admin panel — an underrated real business feature, not a toy
Django auto-generates a full CRUD admin UI from your models, essentially for free
(`admin.site.register(Session)`). **This is a genuine, non-obvious cost/benefit worth naming
in an interview:** for an internal tool or an early-stage product, this can eliminate weeks of
building internal dashboards — a real reason teams choose Django specifically, not just
inertia.

## Common mistakes
- **Fighting the ORM instead of dropping to raw SQL when genuinely needed.** Django's `.raw()`
  and `.extra()` exist for exactly the queries the ORM can't express well — pretending
  everything must go through the ORM abstraction produces worse code than just using the
  escape hatch.
- **Treating Django's "batteries included" as free** — the batteries (admin, ORM, forms,
  auth) are opinionated, and diverging from Django's conventions (a non-standard auth model, a
  non-Django-ORM database layer) fights the framework harder than choosing a minimalist
  framework would have from the start.

## Mental model
**Django is a fully-furnished apartment — move in and most decisions are already made for
you, which is exactly the point.** FastAPI is an empty unit with excellent utilities — you
furnish it exactly how you want, which costs more time but constrains you less.

## Cheat sheet
```
Model  → Django's ORM layer, a class per table
View    → Django's controller (despite the name)
Template → server-rendered presentation layer
MIDDLEWARE list → explicit, centralized, ordered — same mechanism as Express's chain
admin.site.register() → a real, free CRUD admin UI — a genuine business-value feature
```

## Exercises
1. Compare Django's `models.py` ForeignKey pattern against this repo's actual foreign-key
   migrations in `supabase/migrations/`. Write the equivalent Django model for this repo's
   `sessions` table (doctor FK, patient FK, timestamps).
2. Find Django's CSRF middleware in the default `MIDDLEWARE` list. Explain why an API-only
   backend (no server-rendered forms) often disables or reconfigures it — tie back to
   `BACKEND_FUNDAMENTALS.md`'s OWASP section on CSRF.

---

# Part III — Spring Boot: Convention at Enterprise Java Scale

## Why Spring Boot exists as an answer to "plain Spring"
Spring (the older, broader framework) was famously verbose — pages of XML configuration to
wire beans together. **Spring Boot's entire value proposition is convention-over-configuration
on top of Spring**: sensible defaults, auto-configuration based on what's on the classpath, and
an embedded server (no separate Tomcat install/deploy step) — you can go from zero to a running
API in minutes instead of hours of XML.

## The IoC container and annotations — Spring's version of NestJS's DI
```java
@RestController
@RequestMapping("/sessions")
public class SessionController {
    private final SessionService sessionService;

    public SessionController(SessionService sessionService) {   // constructor injection
        this.sessionService = sessionService;
    }

    @GetMapping("/{id}")
    public Session getSession(@PathVariable String id) {
        return sessionService.findById(id);
    }
}
```
**Directly the same Inversion of Control principle as Book 1's NestJS section** — Spring's
IoC container resolves and injects `SessionService` automatically based on its type, the same
constructor-injection pattern NestJS borrowed from the broader enterprise-framework tradition
(Spring predates Angular/NestJS by well over a decade; this pattern flows *from* Java/Spring
*into* the JS ecosystem, not the other way around — worth knowing the actual lineage).

## Spring Security's filter chain — the auth equivalent of Express middleware / Django middleware
Spring Security intercepts every request through a configurable chain of filters (authentication,
authorization, CSRF, CORS) **before** it reaches your controller — structurally the same
concept as Express's middleware chain (Book 1) and Django's `MIDDLEWARE` list, expressed as a
`SecurityFilterChain` bean instead of an ordered array or list. **Recognizing this as the third
instance of the exact same pattern** (ordered request-interception chain) across three
completely different languages is the actual transferable skill this whole series is training.

## `application.properties`/`application.yml` — externalized configuration
```yaml
spring:
  datasource:
    url: ${DATABASE_URL}
server:
  port: ${PORT:8080}
```
Spring Boot's convention for config: externalize everything environment-specific
(`${VAR_NAME}` pulls from an actual environment variable, `:8080` is a default fallback) —
directly the same philosophy as this repo's own `.env`/`.env.example` pattern
(`codebase-reverse-engineering-series/BOOK_2` Part I), expressed in YAML with Spring's own
placeholder syntax instead of a flat `.env` file.

## Common mistakes
- **Over-annotating** — treating every class as needing `@Component`/`@Service`/`@Repository`
  reflexively, without understanding each annotation's actual role in the IoC container's
  classification of beans.
- **Fighting Spring Boot's auto-configuration instead of understanding and overriding it
  deliberately** — the framework's "magic" is discoverable (Spring Boot's own
  auto-configuration reports show exactly what got configured and why) — treating it as an
  unexplainable black box, rather than reading the actual resolved configuration, produces
  cargo-culted fixes.
- **Assuming Spring's verbosity is inherent to Java** — Spring Boot specifically exists to
  counter that reputation; a team still writing pre-Boot-style verbose config is choosing not
  to use the tooling that solves exactly that problem.

## Mental model
**Spring Boot is the JVM ecosystem's answer to the same problem NestJS solves for Node** —
enforced structure via an IoC container, annotations instead of manual wiring, for teams large
enough that convention needs to be enforced by tooling rather than trusted to documentation.

## Cheat sheet
```
@RestController + @RequestMapping → the controller layer
Constructor injection → IoC container resolves dependencies (same principle as NestJS)
SecurityFilterChain → the auth/authz equivalent of Express middleware / Django MIDDLEWARE
application.yml + ${VAR} → externalized config, same philosophy as .env
```

## Exercises
1. Sketch (in comments) a Spring `@RestController` equivalent of this repo's real
   `GET /api/sessions/:id` route from `apps/api/src/routes/sessions.ts` — map `requireAuth`
   middleware to a `SecurityFilterChain` concept.
2. Compare `application.yml`'s `${DATABASE_URL}` pattern against this repo's own
   `turbo.json` `globalEnv` list. Explain, in one paragraph, why both exist to solve the same
   underlying problem (environment-specific config, externalized).

---

# Part IV — The Synthesis: Choosing a Framework, For Real

| Framework | Philosophy | Earns its cost when... |
|---|---|---|
| Express (Book 1) | Minimalist | Small team, agrees on conventions informally, wants max flexibility |
| NestJS (Book 1) | Opinionated (Angular-inspired) | Larger JS/TS team, needs enforced structure |
| FastAPI | Minimalist | Python team wanting speed + types, no need for a full "batteries" framework |
| Django | Opinionated, batteries-included | Needs an admin panel, ORM, auth fast — content-heavy or internal-tool-heavy apps |
| Spring Boot | Opinionated, enterprise-convention | Large Java/JVM org, long-lived codebase, many engineers over many years |

**The actual interview-worthy synthesis:** every opinionated framework in this table
(NestJS/Django/Spring Boot) solves the *same* underlying problem — "convention shouldn't
depend on tribal knowledge" — using the *same* underlying mechanism (an ordered middleware/
filter chain, a DI container, enforced file structure) with different syntax per ecosystem.
Recognizing that convergence, out loud, in an interview, is a stronger answer than knowing any
one framework deeply in isolation.

## Exercise
Pick any two frameworks from the table above that you have NOT used professionally. Using only
this book and Book 1, write the equivalent of this repo's `requireAuth` middleware in each —
confirm both land on the same "ordered request-interception chain" shape, just expressed
differently.

---

# Series Roadmap
- Book 1 — Node.js, Express, NestJS
- **Book 2 (this book)** — FastAPI, Django, Spring Boot
- **Book 3** — REST/GraphQL API design, auth/authz per framework, message queues, background
  jobs, caching, security, scaling
