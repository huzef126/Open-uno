# syntax=docker/dockerfile:1
# Card Clash game server. Build context: the repository root.
#   docker build -f apps/game-server/Dockerfile --target runner   -t card-clash/game-server .
#   docker build -f apps/game-server/Dockerfile --target migrator -t card-clash/migrate .
ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS base
RUN npm install -g pnpm@12.29.0 && npm cache clean --force
ENV CI=true
WORKDIR /repo

# ── Build: install the server and its workspace dependencies, generate Prisma, bundle ──
FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile --filter "@card-clash/game-server..."
RUN pnpm --filter @card-clash/database generate \
 && pnpm --filter @card-clash/game-server build \
 && pnpm --filter @card-clash/game-server deploy --prod --legacy /out

# ── Migrator: one-shot `prisma migrate deploy` (run before starting new server versions) ──
FROM build AS migrator
WORKDIR /repo/packages/database
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ── Runner: bundled server + production node_modules only ──
FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production \
    PORT=4000 \
    HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/game-server/dist ./dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --retries=6 CMD wget -qO- http://127.0.0.1:4000/health || exit 1
CMD ["node", "--enable-source-maps", "dist/index.js"]
