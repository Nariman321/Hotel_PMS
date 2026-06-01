# syntax=docker/dockerfile:1.7
#
# Hotel PMS — apps/workers (pg-boss background process). Многостадийная
# сборка (task 20.2). tsup бандлит src/index.ts в dist/index.js, инлайня
# @hotel-pms/shared (noExternal). @hotel-pms/db и сетевые SDK (pg-boss,
# resend, nodemailer) остаются external и берутся из node_modules.
#
# Контекст сборки — КОРЕНЬ монорепо:
#
#   docker build -f apps/workers/Dockerfile -t hotel-pms-workers .
#
# Обязательные env в проде: DATABASE_URL (та же managed PostgreSQL).
# Опциональные: EMAIL_* / RESEND_API_KEY / SMTP_* (task 10.3),
# BACKUP_ALERT_EMAIL (task 16.5). Health-endpoint поднимается процессом
# (task 14.1). Сигналы SIGTERM/SIGINT → graceful shutdown.

# ---- base ----------------------------------------------------------------
FROM node:20.18.0-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN apk add --no-cache libc6-compat
RUN corepack enable
WORKDIR /app

# ---- deps ----------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/web/package.json apps/web/package.json
COPY apps/workers/package.json apps/workers/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/embed/package.json packages/embed/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---- builder -------------------------------------------------------------
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm --filter @hotel-pms/db generate
RUN pnpm --filter @hotel-pms/workers build

# ---- prod-deps: только продакшн-зависимости воркеров ---------------------
FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/workers/package.json apps/workers/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter @hotel-pms/workers...

# ---- runner --------------------------------------------------------------
FROM base AS runner
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 workers

# Бандл воркеров + продакшн node_modules (включая @prisma/client, pg-boss).
COPY --from=builder --chown=workers:nodejs /app/apps/workers/dist ./apps/workers/dist
COPY --from=prod-deps --chown=workers:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=workers:nodejs /app/packages/db ./packages/db

USER workers
# Health-endpoint воркеров (task 14.1).
EXPOSE 8080

CMD ["node", "apps/workers/dist/index.js"]
