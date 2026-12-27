# Build with the repository root as context: docker build -f apps/api/Dockerfile .
FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS base
ARG NPM_REGISTRY=https://registry.npmjs.org
ARG PRISMA_ENGINES_MIRROR=https://binaries.prisma.sh
ENV npm_config_registry=$NPM_REGISTRY \
    PNPM_CONFIG_REGISTRY=$NPM_REGISTRY \
    PRISMA_ENGINES_MIRROR=$PRISMA_ENGINES_MIRROR
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --global pnpm@11.9.0 \
        --fetch-retries=5 \
        --fetch-retry-mintimeout=20000 \
        --fetch-retry-maxtimeout=120000 \
        --fetch-timeout=300000
WORKDIR /workspace

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/locale/package.json packages/locale/package.json
RUN pnpm install --frozen-lockfile

# Explicit, one-shot target for VPS-002. The API entrypoint never runs migrations.
# The DATABASE_URL is supplied only when this target is executed, not at build time.
FROM deps AS migrate
COPY prisma.config.ts ./prisma.config.ts
COPY apps/api/prisma/schema.prisma apps/api/prisma/schema.prisma
COPY apps/api/prisma/migrations apps/api/prisma/migrations
ENV NODE_ENV=production
USER node
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

FROM deps AS builder
COPY . .
# Prisma 7 reads DATABASE_URL while loading prisma.config.ts; this URL is never used
# to connect to a database and no production credentials enter the build.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm db:generate \
    && pnpm api:build \
    && pnpm --filter api deploy --legacy --prod /deploy/api

# Explicit one-shot seed. Compose fixes SEED_DEMO_CATALOG per environment;
# this build stage is never the runtime API entrypoint.
FROM builder AS operational-seed
# Prisma spawns the configured `tsx` command; only the seed image needs its bin path.
ENV PATH="/workspace/node_modules/.bin:${PATH}"
RUN test -x /workspace/node_modules/.bin/tsx
USER node
CMD ["./node_modules/.bin/prisma", "db", "seed"]

FROM public.ecr.aws/docker/library/node:24-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=builder --chown=node:node /deploy/api/ ./
# pnpm deploy respects .gitignore (which excludes dist), so copy the Nest output explicitly.
COPY --from=builder --chown=node:node /workspace/apps/api/dist/ ./dist/
COPY --from=builder --chown=node:node /workspace/apps/admin/src/assets/fonts/ ./assets/
COPY --from=builder --chown=node:node /workspace/apps/api/assets/order-invoice-template.png ./assets/
COPY --from=builder --chown=node:node /workspace/apps/api/assets/Vazirmatn-Bold.ttf /workspace/apps/api/assets/Vazirmatn-OFL.txt ./assets/
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
