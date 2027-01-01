# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@10.5.2 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/genetics/package.json packages/genetics/package.json
COPY packages/sim/package.json packages/sim/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts
RUN pnpm run check:symbols \
  && pnpm run typecheck \
  && pnpm --filter @biology/server build \
  && pnpm --filter @biology/web exec vite build \
  && pnpm --filter @biology/server deploy --legacy --prod /out/server \
  && rm -rf /out/server/dist \
  && cp -r apps/server/dist /out/server/dist \
  && rm -f /out/server/node_modules/@biology/shared

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    MIGRATIONS_DIR=/app/server/migrations \
    WEB_DIST_DIR=/app/web
WORKDIR /app/server
COPY --from=build --chown=node:node /out/server /app/server
COPY --from=build --chown=node:node /app/apps/web/dist /app/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=25s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "/app/server/dist/index.js"]
