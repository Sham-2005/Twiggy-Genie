# Development Guide — Twiggy Genie X

## 1. Prerequisites

- **Node.js:** `>= 22.0.0`
- **pnpm:** `>= 9.0.0`
- **Supabase PostgreSQL:** pooled `DATABASE_URL` and direct `DIRECT_URL`

## 2. Initial Setup

```bash
# 1. Copy environment template (PowerShell: Copy-Item .env.example .env)
cp .env.example .env

# 2. Configure Supabase URLs (URL-encode special characters in passwords)
#    and generate two distinct 32+ character secrets for JWT_ACCESS_SECRET
#    and JWT_REFRESH_SECRET in your local .env file.

# 3. Install dependencies & build packages
pnpm install
pnpm build:packages

# 4. Generate Prisma Client, apply migrations, and seed Twiggy Genie v1
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed
```

> **Note:** `apps/api` and `database/seed/index.ts` load the root `.env` automatically. Prisma CLI commands (`db:migrate:deploy`, `db:migrate:status`) executed from `database/` expect `DATABASE_URL` and `DIRECT_URL` in the shell environment or `database/.env`.

## 3. Common Commands

| Command                  | Description                                                             |
| ------------------------ | ----------------------------------------------------------------------- |
| `pnpm dev`               | Starts `@twiggy/web` and `@twiggy/api` in parallel                      |
| `pnpm dev:web`           | Starts Vite dev server on `http://localhost:5173`                       |
| `pnpm dev:api`           | Starts Express API with `tsx watch` on `http://localhost:4000`          |
| `pnpm build`             | Builds all workspaces in dependency order                               |
| `pnpm build:packages`    | Builds all packages under `packages/*`                                  |
| `pnpm typecheck`         | Runs `tsc --noEmit` across all workspaces                               |
| `pnpm lint`              | Runs ESLint across the repository                                       |
| `pnpm format`            | Formats source files with Prettier (dataset fixtures are ignored)       |
| `pnpm format:check`      | Verifies formatting without modifying files                             |
| `pnpm test`              | Runs Vitest suites (live Supabase test runs when `DATABASE_URL` is set) |
| `pnpm db:validate`       | Validates `database/prisma/schema.prisma`                               |
| `pnpm db:generate`       | Generates Prisma Client                                                 |
| `pnpm db:migrate:deploy` | Applies committed migrations to Supabase PostgreSQL                     |
| `pnpm db:migrate:status` | Reports Prisma migration status                                         |
| `pnpm db:seed`           | Idempotently seeds `restaurants.json` (120) and `dishes.json` (3,000)   |
| `pnpm db:studio`         | Opens Prisma Studio                                                     |
| `pnpm clean`             | Removes build output (`dist/`) across workspaces                        |

## 4. Environment Variables

Documented in [`.env.example`](../.env.example):

- **Server:** `NODE_ENV`, `API_HOST`, `API_PORT`, `CORS_ORIGIN`, `LOG_LEVEL`
- **Database (Supabase PostgreSQL):** `DATABASE_URL`, `DIRECT_URL`
- **Auth & JWT:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`
- **Frontend:** `VITE_API_BASE_URL`, `VITE_APP_NAME` _(never put secrets in `VITE_*` variables)_
- **Pricing (Phase 4):** `TAX_RATE_BPS` (default `500`), `DELIVERY_FEE_BASE_PAISE` (`3000`), `DELIVERY_FEE_PER_KM_PAISE` (`500`), `FREE_DELIVERY_THRESHOLD_PAISE` (`49900`), `PLATFORM_FEE_PAISE` (`0`)
- **AI Engine (Phase 6):** `AI_PROVIDER` (`gemini`/`groq`/`none`), `AI_MODEL`, `GEMINI_API_KEY` _(local `.env` only — never commit or expose to frontend)_, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, optional `AI_INPUT_COST_PER_1M_USD` / `AI_OUTPUT_COST_PER_1M_USD`
- **Recommendations (Phase 7):** `RECOMMENDATION_CACHE_TTL_SECONDS` (default `300`)

## 5. Testing Layout

```text
tests/
├── unit/          # Dataset loader/idempotency, bcrypt, JWT, availability, geo/ETA, search parser, AI engine
├── integration/   # API health, auth/RBAC/isolation, live Supabase DB, commerce, orders, /mcp, Genie & recommendations
├── security/      # Helmet headers, error redaction, rate limiting, MCP error redaction
└── evaluations/   # Official intents.json + 48 Genie & 54 Recommendation scenarios
```
