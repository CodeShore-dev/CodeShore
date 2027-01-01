# =============================================================================
# infra/selfhost/Dockerfile.app -- 本機自架版的前後端單體 image
#
# 以 Dockerfile.aws 為基礎（Docker Hub 公開 base image、只 build frontend + backend）。差異：
#   1. 前端的 Supabase 設定由 build arg 帶入，指向本機自架的 GoTrue（不是雲端）
#   2. build 前刪掉 apps/frontend/.env：.dockerignore 沒有排除它，否則雲端設定會被複製進 image
# backend 為 NestJS，serve 前端靜態檔 + /api，固定監聽 8080。
# build context 是 repo 根目錄，見 docker-compose.yml 的 app service。
# =============================================================================

# -------- Build Stage --------
FROM node:22.14.0-alpine AS builder

ENV PUPPETEER_SKIP_DOWNLOAD=true

WORKDIR /app

RUN npm install --global pnpm@10.7.1

COPY package.json .npmrc pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

ARG VER=0.0.0-selfhost
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_ADMIN_EMAILS=
# true：登入頁只顯示「本機登入」（走 backend 的 /api/auth/local-login）
ARG VITE_LOCAL_LOGIN=false
ENV VITE_APP_VER=${VER} \
    VITE_SUPABASE_URL=${VITE_SUPABASE_URL} \
    VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY} \
    VITE_ADMIN_EMAILS=${VITE_ADMIN_EMAILS} \
    VITE_LOCAL_LOGIN=${VITE_LOCAL_LOGIN}

COPY nx.json tsconfig.base.json env.d.ts ./
COPY libs/ ./libs
COPY apps/ ./apps

RUN rm -f apps/frontend/.env apps/frontend/.env.local apps/frontend/.env.production \
 && test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_ANON_KEY" \
 && pnpm nx run-many --target=build --projects=frontend,backend --parallel=2 --skip-nx-cache

# -------- Prune Stage --------
FROM builder AS pruner
RUN pnpm prune --prod

# -------- Runtime Stage --------
FROM node:22.14.0-alpine AS runtime

ENV NODE_ENV=production
ENV PORT=8080

WORKDIR /app

COPY --from=pruner /app/dist ./dist
COPY --from=pruner /app/node_modules ./node_modules
COPY --from=pruner /app/package.json ./

EXPOSE 8080

CMD ["node", "dist/apps/backend/main.js"]
