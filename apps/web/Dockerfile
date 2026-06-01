# syntax=docker/dockerfile:1.7
#
# Hotel PMS — apps/web (Next.js 14, App Router). Многостадийная сборка
# (task 20.1, Req 14.x). Использует Next.js standalone output
# (`NEXT_OUTPUT_STANDALONE=1`, см. next.config.js), чтобы рантайм-образ
# содержал минимум: server.js + трассированные node_modules.
#
# Контекст сборки — КОРЕНЬ монорепо (pnpm workspace), т.к. apps/web
# зависит от packages/shared и packages/db (workspace:*), которые
# поставляются как TS-исходники и инлайнятся при сборке.
#
#   docker build -f apps/web/Dockerfile -t hotel-pms-web .
#
# Рантайм слушает PORT (по умолчанию 3000). Обязательные env в проде:
# DATABASE_URL, AUTH_SECRET (см. apps/web/.env.example, task 20.3).

# ---- base: общий слой Node + pnpm через corepack -------------------------
FROM node:20.18.0-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
# libc6-compat нужен некоторым нативным зависимостям на alpine.
RUN apk add --no-cache libc6-compat
RUN corepack enable
WORKDIR /app

# ---- deps: установка зависимостей по кэшируемому набору манифестов --------
FROM base AS deps
# Копируем только манифесты — слой переиспользуется, пока не менялись deps.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc* ./
COPY apps/web/package.json apps/web/package.json
COPY apps/workers/package.json apps/workers/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/embed/package.json packages/embed/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---- builder: сборка Next.js в standalone --------------------------------
FROM base AS builder
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_OUTPUT_STANDALONE=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Prisma client должен быть сгенерирован до сборки web.
RUN pnpm --filter @hotel-pms/db generate
# DATABASE_URL на этапе сборки не требуется для Next build (страницы
# force-dynamic), но Prisma validate в generate использует заглушку.
RUN pnpm --filter @hotel-pms/web build

# ---- runner: минимальный рантайм-образ -----------------------------------
FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
# Непривилегированный пользователь.
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

# Standalone output: server.js + минимальные node_modules.
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

USER nextjs
EXPOSE 3000

# В standalone-сборке монорепо server.js лежит по пути воркспейса.
CMD ["node", "apps/web/server.js"]
