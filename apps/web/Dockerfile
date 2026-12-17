# syntax=docker/dockerfile:1
# Card Clash web app (Next.js standalone). Build context: the repository root.
#   docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_GAME_SERVER_URL=https://api.example.com -t card-clash/web .
# NEXT_PUBLIC_* values are baked into the client bundle, so rebuild when the game server URL changes.
ARG NODE_IMAGE=node:26-alpine

FROM ${NODE_IMAGE} AS base
RUN npm install -g pnpm@12.29.0 && npm cache clean --force
ENV CI=true \
    NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo

FROM base AS build
ARG NEXT_PUBLIC_GAME_SERVER_URL=http://localhost:4000
ARG CC_BUILD_ID
ENV NEXT_PUBLIC_GAME_SERVER_URL=${NEXT_PUBLIC_GAME_SERVER_URL} \
    CC_BUILD_ID=${CC_BUILD_ID}
COPY . .
RUN pnpm install --frozen-lockfile --filter "@card-clash/web..."
RUN pnpm --filter @card-clash/web build

FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --retries=6 CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "apps/web/server.js"]
