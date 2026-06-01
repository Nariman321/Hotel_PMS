# Coding Standards

> Personal engineering standards for React, TypeScript, Next.js and production frontend work.
> Drop this file into a project root (or `docs/`) and reference it from PRs, READMEs, and AI chats.
>
> **Using with GitLab Duo:** open Duo Chat and prefix prompts with
> `Follow the rules in CODING_STANDARDS.md.` — Duo reads repository context.

---

## Table of Contents

1. [Production Code Quality](#1-production-code-quality)
2. [Modern React + TypeScript](#2-modern-react--typescript)
3. [Vercel & Next.js Best Practices](#3-vercel--nextjs-best-practices)
4. [Frontend Design](#4-frontend-design)
5. [Debugging & Troubleshooting](#5-debugging--troubleshooting)

---

## 1. Production Code Quality

### Code Principles

- Write code for humans first, machines second. Clarity over cleverness.
- Single Responsibility: each function/component does one thing well.
- DRY with judgment: extract only when duplication is 3+ and abstraction is stable.
- YAGNI: don't build features or abstractions until needed.
- Fail fast: validate inputs early, throw meaningful errors.

### Error Handling

- Never swallow errors silently. Log or re-throw with context.
- Use typed error classes for domain errors (`NotFoundError`, `ValidationError`).
- API responses: consistent shape `{ data, error, meta }`. Proper HTTP status codes.
- User-facing errors: friendly message plus actionable guidance.

### Security

- Input validation on both client and server. Never trust client data.
- Parameterized queries. No string concatenation for SQL/NoSQL.
- Sanitize HTML output to prevent XSS.
- Auth: httpOnly cookies for tokens, short expiry, refresh rotation.
- Secrets: environment variables only. Never commit to git.
- Dependencies: pin versions, audit regularly, remove unused packages.

### Performance

- Measure before optimizing. Use profiling tools, not intuition.
- Database: index frequently queried fields, paginate, avoid N+1.
- Caching: HTTP cache headers, CDN for static, in-memory for hot data.
- Bundle size: tree-shake, code-split, analyze with bundler visualizer.

### Testing Strategy

- Unit tests: pure functions, utilities, hooks. Fast, isolated, no network.
- Integration tests: component + API interaction, database operations.
- E2E tests: critical user flows only (login, checkout, core feature).
- Test behavior, not implementation. Tests should survive refactors.

### Git & Collaboration

- Conventional commits: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`.
- Small focused PRs (< 400 lines). One concern per PR.
- Branch naming: `feature/short-description`, `fix/issue-number`.

---

## 2. Modern React + TypeScript

### TypeScript Configuration

- `strict: true` always. No `any` unless explicitly justified with a comment.
- Use `interface` for object shapes that may be extended, `type` for unions/intersections/utilities.
- Prefer `const` assertions and `satisfies` operator for type-safe literals.

### Component Typing

- Props: define with `interface`. Export for reuse. Use `PropsWithChildren` when wrapping.
- Events: `React.MouseEvent<HTMLButtonElement>`, `React.ChangeEvent<HTMLInputElement>`.
- Refs: `useRef<HTMLDivElement>(null)`. Always type the element.
- Generic components: `function List<T>({ items }: { items: T[] })` for reusable patterns.

### Hooks

- Custom hooks: prefix with `use`. Return typed tuples or objects.
- `useEffect` cleanup: always return cleanup for subscriptions, timers, `AbortController`s.
- Never call hooks conditionally.

### File Organization

- Feature-based folders: `src/features/auth/`, `src/features/dashboard/`.
- Barrel exports (`index.ts`) per feature.
- Colocate tests: `Component.test.tsx` next to `Component.tsx`.
- Shared utilities in `src/lib/` or `src/utils/`.

### Naming Conventions

- Components: `PascalCase` (`UserCard.tsx`).
- Hooks: `camelCase` with `use` prefix (`useAuth.ts`).
- Utils: `camelCase` (`formatDate.ts`).
- Constants: `UPPER_SNAKE_CASE`.
- Types/Interfaces: `PascalCase`, no `I` prefix.

### Import Order

1. React / framework imports
2. Third-party libraries
3. Internal aliases (`@/components`, `@/lib`)
4. Relative imports
5. Styles / CSS

---

## 3. Vercel & Next.js Best Practices

### Next.js / Vercel Conventions

- Use App Router (`app/`) for new projects. Pages Router only for legacy.
- Server Components by default. Add `"use client"` only when needed (state, effects, browser APIs).
- Data fetching: async Server Components with `fetch()` + `revalidate`, or server actions.
- Metadata: export `metadata`/`generateMetadata` from page/layout for SEO.
- Images: always use `next/image` with explicit `width`/`height` or `fill` + `sizes`.
- Fonts: use `next/font/google` or `next/font/local`. No external stylesheet links.

### React Patterns

- Function components with hooks. No class components.
- State: `useState` for local, `useReducer` for complex, Zustand/Jotai for global. Avoid prop drilling > 2 levels.
- Effects: minimize `useEffect`. Prefer derived state, event handlers, or server-side logic.
- Keys: stable unique IDs. Never array index for dynamic lists.
- Memoization: `React.memo`, `useMemo`, `useCallback` only when profiling shows need.

### Deployment & Edge

- Environment variables: `NEXT_PUBLIC_` prefix for client-side only.
- Edge functions for latency-sensitive routes (middleware, geo-routing).
- ISR for content that changes hourly/daily.
- Vercel Analytics + Speed Insights for production monitoring.

### Error Handling

- `error.tsx` boundaries at route segment level.
- `not-found.tsx` for 404 pages.
- `loading.tsx` or Suspense boundaries for streaming.
- Global error boundary at app root for unexpected crashes.

---

## 4. Frontend Design

### Visual & UX Principles

- Mobile-first responsive design. Start from 320px, scale up.
- Consistent spacing scale (4px base: 4, 8, 12, 16, 24, 32, 48, 64, 96).
- Typography hierarchy: max 2 font families. Use `font-display: swap`.
- Color: define semantic tokens (`--color-primary`, `--color-surface`, `--color-text`). Support dark mode.
- Animations: prefer CSS transitions/transforms. Respect `prefers-reduced-motion`.
- Images: next-gen formats (WebP/AVIF), explicit dimensions, lazy-load below fold.

### Component Architecture

- Atomic design: atoms -> molecules -> organisms -> templates -> pages.
- Each component owns its styles (CSS Modules, Tailwind, or colocated CSS-in-JS).
- Props interface first: define the API before implementation.
- Separate presentational components from data-fetching containers.

### Accessibility (a11y)

- Semantic HTML always (`nav`, `main`, `article`, `section`, `button` vs `div`).
- All interactive elements keyboard-accessible.
- ARIA labels on icons and non-text controls.
- Color contrast >= 4.5:1 for text, >= 3:1 for large text.
- `:focus-visible` outlines: never remove without replacement.

### Performance

- Core Web Vitals: LCP < 2.5s, FID < 100ms, CLS < 0.1.
- Code-split routes. Lazy-load heavy components.
- Minimize third-party scripts. Defer non-critical JS.
- Resource hints: `preconnect`, `prefetch`, `preload` for critical assets.

---

## 5. Debugging & Troubleshooting

### Approach

1. Reproduce the issue consistently before fixing.
2. Isolate: narrow down to the smallest failing unit.
3. Read the error message fully. Stack traces point to the cause, not the symptom.
4. Check recent changes first (`git diff`, `git log --oneline -10`).
5. Fix the root cause, not the symptom.

### Frontend Debugging

- Console: `console.table` for arrays/objects, `console.group` for nested logs.
- React DevTools: component tree, props, state, hooks, re-render highlights.
- Network tab: verify request/response payloads, status codes, timing.
- Performance tab: identify long tasks, layout thrashing, excessive re-renders.

### Common React Issues

- Infinite re-renders: check `useEffect` dependencies, object/array references.
- Stale closures: ensure deps array includes all referenced variables.
- Hydration mismatch: server and client must render identical initial HTML.
- Memory leaks: cleanup subscriptions, abort fetch on unmount.

### Build & Tooling Issues

- Module not found: check import paths, case sensitivity, `tsconfig` paths.
- Type errors: read the full error. TS errors are verbose but precise.
- HMR not working: check for circular imports.
- Build OOM: increase Node memory (`NODE_OPTIONS=--max-old-space-size=4096`).

### When Stuck

- Rubber duck: explain the problem out loud or in writing.
- Minimal reproduction: strip away everything unrelated.
- Search with exact error message in quotes.
- Take a break. Fresh eyes find bugs faster.
