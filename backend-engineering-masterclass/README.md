# Backend Engineering Masterclass

**Relationship to `interview-material/`:** this series does not re-teach what's already
covered there. `BACKEND_FUNDAMENTALS.md` owns auth/caching/API-semantics theory,
`PYTHON_FASTAPI_MASTERY.md` owns FastAPI, `PRODUCTION_OPERATIONS_MASTERY.md` owns scaling and
production architecture, `SYSTEM_DESIGN_WORKBOOK.md` owns distributed-systems design. Every
book below **cross-references** those instead of duplicating them, and spends its own pages on
genuinely uncovered ground: specific framework internals (Express, NestJS, Django, Spring
Boot), REST/GraphQL API design, and the operational layer (message queues, background jobs,
framework-specific security) that hasn't been written yet.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — Node.js, Express, NestJS](BOOK_1_NODEJS_EXPRESS_NESTJS.md) | The JS/TS backend stack — grounded in this repo's real Express API | ~372 lines |
| [Book 2 — FastAPI, Django, Spring Boot](BOOK_2_FASTAPI_DJANGO_SPRINGBOOT.md) | Cross-language framework comparison, "batteries included vs minimalist" philosophy | ~257 lines |
| [Book 3 — APIs, Auth, Jobs, Queues, Caching, Security, Scaling](BOOK_3_APIS_AUTH_QUEUES_SCALING.md) | REST/GraphQL design, message queues (Kafka/RabbitMQ/SQS — closes the gap flagged in `SYSTEM_DESIGN_WORKBOOK.md`), framework-specific auth/security | ~387 lines |

**Series complete.**
