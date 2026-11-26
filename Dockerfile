# Build stages:
# base    - pinned Node.js + pnpm + uv
# deps    - install production dependencies
# dev     - development server with hot reload
# tools   - full toolchain for tests, linting, eval
# build   - Next.js production build
# runner  - minimal production image

# --- base ---
FROM node:22.16-slim AS base
RUN corepack enable && corepack prepare pnpm@10.28.2 --activate
# Install uv for Python tooling
COPY --from=ghcr.io/astral-sh/uv:0.13.10 /uv /usr/local/bin/uv
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# --- deps ---
FROM base AS deps
COPY package.json pnpm-lock.yaml .npmrc* ./
RUN pnpm install --frozen-lockfile --prod=false
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen

# --- dev ---
FROM deps AS dev
COPY . .
ENV NODE_ENV=development
EXPOSE 3000
CMD ["pnpm", "dev"]

# --- tools ---
FROM deps AS tools
COPY . .
ENV NODE_ENV=test
# Default: sleep forever so the container stays up for ad hoc commands
CMD ["sleep", "infinity"]

# --- build ---
FROM deps AS build
COPY . .
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# Provide a dummy DATABASE_URL for build-time (Next.js needs it for standalone build)
ENV DATABASE_URL=postgres://postgres:postgres@localhost:5432/factcheck
RUN pnpm build

# --- runner ---
FROM node:22.16-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public

# Copy drizzle migrations and startup migrator
COPY --from=build /app/src/db/migrations ./src/db/migrations
COPY --from=build /app/src/db/migrate.mjs ./src/db/migrate.mjs

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:3000/api/health').then(r=>{if(!r.ok)throw 1}).catch(()=>process.exit(1))"

CMD ["sh", "-c", "node src/db/migrate.mjs && node server.js"]
