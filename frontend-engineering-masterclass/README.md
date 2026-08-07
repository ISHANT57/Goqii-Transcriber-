# Frontend Engineering Masterclass

**Relationship to `interview-material/`:** `JAVASCRIPT_TYPESCRIPT_MASTERY.md` owns the JS
language engine (event loop, closures, generics). `REACT_NEXTJS_MASTERY.md` owns React
internals, Server/Client Components, and rendering mechanics. This series cross-references
both rather than repeating them, and spends its own pages on genuinely uncovered ground: HTML/
CSS, browser platform APIs, Vite, the state-management landscape, routing philosophy,
component architecture patterns, accessibility beyond the basics, animation technique,
enterprise folder structures, and reverse-engineering an unfamiliar React codebase.

| Book | Focus | Length |
|---|---|---|
| [Book 1 — HTML, CSS, JavaScript & TypeScript Foundations](BOOK_1_HTML_CSS_JAVASCRIPT_TYPESCRIPT.md) | Semantic HTML, the cascade/box model, browser APIs (DOM, `fetch`, `MediaRecorder`, IndexedDB), TypeScript for components | ~433 lines |
| [Book 2 — React, Next.js & Vite](BOOK_2_REACT_NEXTJS_VITE.md) | Vite's dev-server architecture, the state-management landscape, file-based vs config-based routing, component architecture patterns | ~334 lines |
| [Book 3 — Performance, Accessibility, Production](BOOK_3_PERFORMANCE_ACCESSIBILITY_PRODUCTION.md) | Core Web Vitals, focus management, animation technique, enterprise folder structures, error boundaries, deployment, reverse-engineering React apps | ~485 lines |

**Series complete.** Every real example is grounded in `apps/web` — `button.tsx`'s CVA
pattern, the login form's real accessibility wins, `next.config.js`'s actual monorepo-root
bug, real `NEXT_PUBLIC_` usage — not invented for teaching purposes.
