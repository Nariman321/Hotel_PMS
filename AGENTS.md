# AGENTS.md — Instructions for AI Assistants

This file is read first by AI coding assistants (GitLab Duo, Claude, Cursor, Cline, etc.).
It tells the assistant **how to work on this project** and where to find context.

---

## 1. Project Snapshot

- **Name:** Hotel_PMS — multi-tenant SaaS hotel property management for the Kazakhstan market.
- **Stack:** Next.js 14 (App Router) + TypeScript strict, PostgreSQL + Prisma + RLS, NextAuth.js v5, pg-boss, Tailwind, shadcn/ui, next-intl.
- **Repo layout:** pnpm + turborepo monorepo
  - `apps/web` — Next.js application
  - `apps/workers` — Node worker process (pg-boss jobs)
  - `packages/db` — Prisma schema, migrations, client extension
  - `packages/shared` — domain types, zod schemas, `money.ts`, `date.ts`
  - `packages/embed` — public booking widget

---

## 2. Source of Truth (read these every session)

| Document             | Path                                                                             | Purpose                                                    |
| -------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Coding standards     | [`CODING_STANDARDS.md`](./CODING_STANDARDS.md)                                   | React/TS/Next.js rules, security, testing                  |
| Requirements         | [`docs/specs/hotel-pms/requirements.md`](./docs/specs/hotel-pms/requirements.md) | 23 functional + non-functional requirements                |
| Design               | [`docs/specs/hotel-pms/design.md`](./docs/specs/hotel-pms/design.md)             | Architecture, data model, RLS, indexes                     |
| **Tasks (the plan)** | [`docs/specs/hotel-pms/tasks.md`](./docs/specs/hotel-pms/tasks.md)               | 191 tasks across 21 phases. **`[x]` = done, `[ ]` = todo** |

> **Two synced copies exist.** `.kiro/specs/hotel-pms/` is the **canonical source** maintained by the Kiro IDE's spec tooling. `docs/specs/hotel-pms/` is an **identical mirror** for AIs/tools that don't read `.kiro/` (Copilot, Cursor, Cline, etc.). They are kept byte-for-byte in sync.
>
> **If you edit a spec or tick a task checkbox, update BOTH copies** (or copy `.kiro/specs/hotel-pms/* → docs/specs/hotel-pms/`). When in doubt, `.kiro/specs/` wins.

---

## 3. How to Resume Work (the workflow)

When the user says **"continue", "что дальше", "next task"** or similar:

1. Open `docs/specs/hotel-pms/tasks.md`.
2. Find the **first unchecked task** (`- [ ]`) in document order.
3. Read its `_Requirements:` reference and the matching section of `requirements.md` and `design.md`.
4. Implement only that task. Do not skip ahead, do not bundle multiple tasks unless the user asks.
5. After the implementation passes the task's `Acceptance:` criteria:
   - Run typecheck, lint, and any relevant tests.
   - Change `- [ ]` to `- [x]` for that task in `tasks.md`.
6. Report what changed in 2–4 sentences and stop. Wait for the user.

If a task is ambiguous, ask one focused clarifying question instead of guessing.

---

## 4. Progress Snapshot (update when phases complete)

Last updated: 2026-05-29.

- ✅ **Phase 0 — Foundation** (8/8): monorepo, Next.js, workers, Prisma, shared, CI, Husky, fonts.
- 🟡 **Phase 1 — Database** (7/10): models, init migration, EXCLUDE constraints, partial indexes, audit immutability, folio writability, RLS. **Deferred (not on critical path): 1.8 audit partitioning, 1.9 perf indexes, 1.10 seed — to be done before production.**
- 🟡 **Phase 2 — Multi-tenancy & Auth** (5/10): Prisma RLS extension (`withTenant`), Tenant_Resolver middleware, NextAuth credentials, login lockout, single login error message. **Pending: 2.6 RBAC `requireRole`, 2.7 sliding refresh + returnTo, 2.8 tenant registration, 2.9 auto-create HOTEL_OWNER + Setup_Progress, 2.10 theme/locale switch.**
- ⬜ **Phases 3–20** — not started.

**Critical-path order chosen by the product owner:** multitenancy → auth → rooms → rates → reservations → grid → check-in/out → folio → booking_engine. Auxiliary tasks (audit partitioning, perf indexes, backups, dashboards, deployment) are deferred until after a first working prototype.

**Next task to pick up:** `2.6 RBAC requireRole` (per critical-path order).

> **Connected DB:** Neon PostgreSQL 17 (Frankfurt). `DATABASE_URL` lives in `packages/db/.env` and the repo root `.env` (both gitignored). 6 migrations applied: init, exclude_constraints, partial_unique_indexes, audit_immutable, folio_writability, rls.

---

## 5. House Rules

- **TypeScript strict, no `any`** without a justifying comment.
- **All money is `Decimal(15,2)` KZT**. Use `formatKzt`/`parseKzt` from `packages/shared`.
- **All times are stored in UTC**, displayed in tenant timezone.
- **Every tenant-scoped query goes through the Prisma extension** that sets `app.current_tenant_id`. Never bypass RLS.
- **Database changes only through Prisma migrations.** No `prisma db push` on shared envs.
- **Server Actions for mutations**, Server Components for reads, `"use client"` only when state/effects are needed.
- **Idempotency:** mutating endpoints accept `Idempotency-Key`.
- **Conventional commits.** Small focused PRs (< 400 lines).

For the full ruleset see [`CODING_STANDARDS.md`](./CODING_STANDARDS.md).

---

## 6. Common Commands

```bash
pnpm install                              # install all workspaces
pnpm --filter web dev                     # run Next.js dev server
pnpm --filter workers dev                 # run worker process
pnpm --filter db prisma migrate dev       # apply pending migrations
pnpm --filter db prisma studio            # inspect DB
pnpm --filter db seed                     # local seed
pnpm lint && pnpm typecheck               # required before commit
```

---

## 7. Out of Scope for AI

- Do **not** push directly to `main`.
- Do **not** create commits unless explicitly asked.
- Do **not** run destructive DB commands (`reset`, `db push --force`) on anything but local.
- Do **not** modify CI secrets, `.env`, or husky hooks without confirmation.
