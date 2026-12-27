# Phase 11.1 — Production Deployment Audit & Preparation

**Project:** Twiggy Genie X  
**Date:** 2026-12-27  
**Deployment Status:** Prepared locally — **not yet deployed** (zero live URLs invented; awaiting manual credential rotation and hosting setup).

---

## 1. Deployment Architecture

```text
User Browser
    |
    v
Vercel Frontend (apps/web, Vite 6 SPA, VITE_API_BASE_URL)
    |  HTTPS JSON / SSE + Bearer JWT (memory) + HttpOnly Refresh Cookie (SameSite=None; Secure)
    v
Render Express Backend (apps/api, Node 22, trust proxy = 1)
    |
    +---- REST API (/api/v1/*)
    |
    +---- AI Genie (/api/v1/genie/*, SSE streaming)
    |
    +---- Remote MCP Streamable HTTP (/mcp, 13 typed tools, Bearer JWT)
    |
    +---- Health / Readiness (/health/live, /health/ready, /health) & ADMIN /metrics
    |
    v
Supabase PostgreSQL (Prisma 6 ORM, transaction pooler + direct migrations)
```

Both the REST API and Remote MCP Server (`/mcp`) run cleanly inside **one** Render Node.js web service, sharing the exact same Express app, commerce services, JWT middleware, and Prisma client with zero duplicated business logic.

---

## 2. Genuine Deployment Issues Found & Fixed

| #   | Issue Found                                                                                                                                                                                                   | Fix Applied                                                                                                                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **`render.yaml` omitted `@twiggy/database` build step** — `pnpm build:packages` builds `./packages/*` only, NOT `database/`, so `@twiggy/api` would crash on Render looking for `database/dist/src/index.js`. | Updated `render.yaml` `buildCommand` to include `pnpm --filter @twiggy/database build`.                                                                                |
| 2   | **Backend ignored `process.env.PORT`** — Render injects `PORT` dynamically; `apps/api` only read `API_PORT`.                                                                                                  | Added optional `PORT` to `apps/api/src/config/env.ts` and bound `env.PORT ?? env.API_PORT` in `apps/api/src/index.ts`.                                                 |
| 3   | **Cross-origin refresh cookies blocked (`SameSite=Lax`)** — Separate `*.vercel.app` and `*.onrender.com` domains won't send `SameSite=Lax` cookies on credentialed `fetch`.                                   | Added `COOKIE_SAME_SITE` (default `none` in `production` with enforced `secure: true`, `lax` in dev/test) across `cookies.ts`, `auth.ts`, `app.ts`, and `render.yaml`. |
| 4   | **Missing `trust proxy` behind Render TLS terminator** — Rate limiting would group all users under the load balancer IP.                                                                                      | Enabled `app.set('trust proxy', 1)` when `NODE_ENV === 'production'` in `apps/api/src/app.ts`.                                                                         |
| 5   | **Custom headers hidden from cross-origin browser clients** — Browser MCP Inspector & frontend error tracking need `mcp-session-id`, `x-request-id`, `x-correlation-id`, `retry-after`.                       | Added `exposedHeaders` to `cors(...)` in `apps/api/src/app.ts`.                                                                                                        |
| 6   | **Missing `NODE_VERSION` pin in `render.yaml` & explicit `framework: vite` in `vercel.json`**                                                                                                                 | Pinned `NODE_VERSION: 22.18.0` in `render.yaml`; set `"framework": "vite"` in `vercel.json`.                                                                           |
| 7   | **2 stray root files from shell redirection** (`3.25.76` 0 bytes, `v.startsWith('4.')).slice(-5))` 399 bytes)                                                                                                 | Removed both files cleanly.                                                                                                                                            |

---

## 3. Render Configuration (`render.yaml`)

- **Root directory:** Repository root (`.`) — monorepo workspace.
- **Runtime:** Node `22.18.0` (`engines.node >= 22.0.0`, `pnpm >= 9.0.0`, verified locally on `node v22.18.0` / `pnpm 12.30.1`).
- **Build command:**
  ```bash
  pnpm install --frozen-lockfile && pnpm db:generate && pnpm --filter @twiggy/database build && pnpm build:packages && pnpm build:api
  ```
- **Start command:**
  ```bash
  pnpm --filter @twiggy/api start
  ```
- **Health check path:** `/health/ready` (`200 OK` when PostgreSQL responds to `SELECT 1` within `3s`; `503` if DB unreachable; optional AI/weather providers never fail readiness).
- **Port binding:** Uses `process.env.PORT ?? process.env.API_PORT` on `0.0.0.0`.
- **Note on Render `starter` vs `free` tier:** `render.yaml` specifies `plan: starter` (always-on, no cold-start sleep; adjust in Render dashboard if choosing free tier for demo).

---

## 4. Vercel Configuration (`vercel.json`)

- **Root directory:** Repository root (`.`) — required so `pnpm` resolves workspace package `@twiggy/shared`.
- **Framework:** `vite`
- **Install command:** `pnpm install --frozen-lockfile`
- **Build command:** `pnpm build:packages && pnpm build:web` (builds `packages/*` including `@twiggy/shared`, then compiles `apps/web/dist`).
- **Output directory:** `apps/web/dist`
- **SPA rewrite fallback:** `/(.*)` → `/index.html` (supports React Router deep links like `/orders/:id`, `/groups/:id`, `/genie`, `/analytics`).
- **Localhost & secret check:** Zero `localhost` references in `apps/web/src`; zero secrets or `localhost:4000` in compiled `apps/web/dist/assets/*.js`.

---

## 5. Required Environment Variables Checklist

_(Names and purposes only — **zero** secret values stored or printed.)_

| Variable                                                                                | Application       | Required                | Purpose                                                                     | User Action                                                          |
| --------------------------------------------------------------------------------------- | ----------------- | ----------------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `NODE_ENV`                                                                              | API / Render      | Yes                     | Enables JSON logs, `Secure` cookies, `trust proxy`, hides stack traces      | Pre-set to `production` in `render.yaml`                             |
| `NODE_VERSION`                                                                          | Render            | Recommended             | Pins Node 22 runtime                                                        | Pre-set to `22.18.0` in `render.yaml`                                |
| `PORT`                                                                                  | Render            | Auto-injected           | Listening port                                                              | Injected automatically by Render                                     |
| `API_HOST`                                                                              | API               | No                      | Bind interface (`0.0.0.0`)                                                  | Pre-set in `render.yaml`                                             |
| `LOG_LEVEL`                                                                             | API               | No                      | Structured log threshold (`info`)                                           | Pre-set in `render.yaml`                                             |
| `CORS_ORIGIN`                                                                           | API               | Yes                     | Exact HTTPS frontend origin allowlist (comma-separated)                     | Set to `https://<your-vercel-domain>` in Render dashboard            |
| `COOKIE_SAME_SITE`                                                                      | API               | No                      | Cross-origin refresh cookie policy (`none` forces `Secure`)                 | Pre-set to `none` in `render.yaml` (set `lax` only if same-site)     |
| `DATABASE_URL`                                                                          | API / Prisma      | Yes                     | Supabase transaction pooler URI (`:6543`, `pgbouncer=true&sslmode=require`) | **Rotate Supabase DB password**, then set fresh URI in Render        |
| `DIRECT_URL`                                                                            | Prisma CLI        | For migrations          | Supabase direct/session URI (`:5432`, `sslmode=require`)                    | **Rotate Supabase DB password**, then set fresh URI in Render        |
| `JWT_ACCESS_SECRET`                                                                     | API / Auth        | Yes                     | HS256 access token signing key (≥ 32 chars)                                 | Generate fresh secret (`openssl rand -hex 32`), add in Render        |
| `JWT_REFRESH_SECRET`                                                                    | API / Auth        | Yes                     | HS256 refresh token signing key (distinct from access secret)               | Generate second fresh secret (`openssl rand -hex 32`), add in Render |
| `JWT_ISSUER` / `JWT_AUDIENCE`                                                           | API / Auth        | No                      | JWT claim validation (`twiggy-genie-x` / `twiggy-genie-x-api`)              | Defaults safe; override if desired                                   |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN`                                      | API / Auth        | No                      | Token TTLs (`15m` / `7d`)                                                   | Defaults safe                                                        |
| `AI_PROVIDER` / `AI_MODEL`                                                              | AI Engine         | No                      | `gemini` (`none` disables LLM) / `gemini-2.0-flash`                         | Pre-set in `render.yaml`                                             |
| `GEMINI_API_KEY`                                                                        | AI Engine         | If `AI_PROVIDER=gemini` | Server-side Gemini key (`x-goog-api-key` header)                            | Add fresh restricted key in Render dashboard                         |
| `AI_TIMEOUT_MS` / `AI_MAX_RETRIES`                                                      | AI Engine         | No                      | LLM timeout/retry bounds (`12000` / `2`)                                    | Defaults safe                                                        |
| `AI_INPUT_COST_PER_1M_USD` / `AI_OUTPUT_COST_PER_1M_USD`                                | AI Engine         | No                      | Optional cost telemetry                                                     | Optional                                                             |
| `WEATHER_PROVIDER` / `WEATHER_CACHE_TTL_SECONDS`                                        | Rec Engine        | No                      | Key-less Open-Meteo weather context (`open_meteo` / `1800`)                 | Pre-set in `render.yaml`                                             |
| `RECOMMENDATION_CACHE_TTL_SECONDS`                                                      | Rec Engine        | No                      | In-memory cache TTL (`300`)                                                 | Default safe                                                         |
| `TAX_RATE_BPS`, `DELIVERY_FEE_*`, `FREE_DELIVERY_THRESHOLD_PAISE`, `PLATFORM_FEE_PAISE` | Commerce          | No                      | Pricing rates in integer paise / bps                                        | Defaults disclosed in checkout preview                               |
| `SLOW_REQUEST_THRESHOLD_MS` / `SHUTDOWN_TIMEOUT_MS`                                     | Observability     | No                      | Slow-request warn threshold / drain timeout (`1500` / `10000`)              | Pre-set in `render.yaml`                                             |
| `VITE_API_BASE_URL`                                                                     | Frontend / Vercel | Yes                     | Public backend REST base URL                                                | Set to `https://<your-render-domain>/api/v1` in Vercel               |
| `VITE_APP_NAME`                                                                         | Frontend / Vercel | No                      | App display title (`Twiggy Genie X`)                                        | Optional in Vercel                                                   |

---

## 6. Database Safety

- Existing Supabase PostgreSQL migrations (`0001_init` through `0007_group_orders` — **7 migrations**) are already applied and verified up to date (`prisma migrate status`).
- **No destructive migration is required.**
- **No production seeding is required** — official dataset (`120` restaurants, `3,000` dishes, `840` operating-hour records) is already persisted and verified intact.
- Do **not** run `prisma migrate reset`, `db push --force-reset`, or `pnpm db:seed` against production. For future migrations only, run `pnpm db:migrate:deploy` with `DIRECT_URL`.
- Enable automated daily backups / PITR in Supabase dashboard before launch.

---

## 7. Health-Check & MCP Verification Commands (Post-Deploy)

Replace `<API_URL>` with your actual live Render HTTPS origin once deployed:

```bash
# Liveness (always 200 when process is up)
curl -i https://<API_URL>/health/live

# Readiness (200 when Supabase SELECT 1 responds within 3s; 503 otherwise)
curl -i https://<API_URL>/health/ready

# Summary health (backward compatible)
curl -i https://<API_URL>/health

# Verify /metrics is strictly protected (must return 401 without ADMIN JWT)
curl -i https://<API_URL>/metrics

# Verify /mcp rejects unauthenticated calls (must return 401)
curl -i -X POST https://<API_URL>/mcp \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'

# Initialize authenticated MCP session (after registering/logging in a test user)
curl -i -X POST https://<API_URL>/mcp \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"verify","version":"1.0"}}}'
```

---

## 8. CORS & Cookie Requirements

- `CORS_ORIGIN` must match the exact HTTPS origin of Vercel (`https://<project>.vercel.app` — no trailing slash, never `*` when `credentials: true`). Include preview/custom domains comma-separated only if needed.
- `COOKIE_SAME_SITE=none` sets `HttpOnly; Secure; SameSite=None; Path=/api/v1/auth` so cross-origin `POST /api/v1/auth/refresh` succeeds from Vercel to Render over HTTPS.
- `exposedHeaders` includes `mcp-session-id`, `x-request-id`, `x-correlation-id`, and `retry-after` so browser MCP clients and UI error tracking can read them.
- **Note for strict browsers:** Safari/ITP or browsers blocking third-party cookies across unrelated domains may eventually block `vercel.app` → `onrender.com` cookies. Long-term best practice is custom subdomains sharing one root domain (e.g. `app.example.com` + `api.example.com` with `COOKIE_SAME_SITE=lax`) or a Vercel `/api` rewrite proxy.

---

## 9. Remaining Manual Steps

1. Rotate the **Supabase PostgreSQL password** shared earlier in chat.
2. Generate two fresh distinct JWT secrets (`openssl rand -hex 32`) and a restricted `GEMINI_API_KEY`.
3. Create the Render Web Service from `render.yaml` and fill all `sync: false` secrets.
4. Create the Vercel project from `vercel.json`, set `VITE_API_BASE_URL=https://<render-url>/api/v1`, and deploy.
5. Update `CORS_ORIGIN` in Render to the exact deployed Vercel HTTPS URL (and redeploy Render if changed).
6. Run the post-deploy `curl` checks above plus one end-to-end smoke test (register → reload page to confirm refresh cookie → discover → cart → preview → confirm → track → Genie → `/mcp`).
7. Commit and push the verified working tree (never commit `.env`).

---

## 10. Known Deployment Limitations

- **Single-instance in-memory state:** MCP sessions (`30m` TTL), `express-rate-limit` counters, `ApiMetricsRegistry`, recommendation/analytics TTL caches, and Open-Meteo weather cache live in-process. Keep Render at **1 instance** until backed by Redis/shared storage.
- **Third-party cookie policies:** Cross-site `*.vercel.app` → `*.onrender.com` refresh cookies rely on `SameSite=None; Secure`; browsers with strict third-party cookie blocking may require same-site custom subdomains or a reverse proxy.
- **MCP session persistence:** Service restarts/redeploys clear in-memory MCP sessions; external clients should re-initialize.
- **Dev/test advisories:** `pnpm audit --prod` reports `0` vulnerabilities; `7` dev/test-only advisories (`tinypool`, `vitest`, `@vitest/mocker`, `parse5`, `deepmerge-ts`) remain deferred to a post-launch major upgrade PR.
- **Payment & tracking stubs:** Payments (`COD` / `ONLINE_PLACEHOLDER`) and delivery progress (`isSimulatedProgress: true`) are simulated; allergen labels are catalog-based, not lab-certified.
- **Historical Git commits:** Initial commits retain superseded `.env.example` JWT strings (confirmed unused locally; optional history rewrite if required by org policy).

---

## 11. Final Readiness Verdict

**APPROVED** (for proceeding to **Phase 11.2 — Manual Credential Setup & Live Deployment**). Live deployment itself has **not** occurred yet.
