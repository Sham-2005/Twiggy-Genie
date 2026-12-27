# Production Environment Configuration Guide — Twiggy Genie X

> **Security Rule:** This document lists variable **names and purposes only**. Never commit `.env` files, real passwords, API keys, or JWT secrets. Supply all secrets through your hosting provider's encrypted environment configuration.

## 1. Backend API & Remote MCP Server (`apps/api`)

| Variable                           | Required                | Default / Example                                                                | Purpose                                                                                                |
| ---------------------------------- | ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `NODE_ENV`                         | Yes                     | `production`                                                                     | Enables JSON logs, `Secure` cookies, and suppresses error stack traces                                 |
| `API_HOST`                         | No                      | `0.0.0.0`                                                                        | Network interface to bind                                                                              |
| `PORT`                             | Platform-injected       | _(set by Render, e.g. `10000`)_                                                  | Takes precedence over `API_PORT` when injected by hosting platform                                     |
| `API_PORT`                         | No                      | `4000`                                                                           | Local development fallback port (hosts REST API + `/mcp` + `/health/*` + `/metrics`)                   |
| `CORS_ORIGIN`                      | Yes                     | `https://<your-frontend-domain>`                                                 | Comma-separated exact HTTPS allowlist (never `*` with credentials)                                     |
| `COOKIE_SAME_SITE`                 | No                      | `none` in prod (`lax` in dev)                                                    | Refresh-cookie `SameSite` policy (`none` enforces `Secure=true` for cross-origin Vercel → Render auth) |
| `LOG_LEVEL`                        | No                      | `info`                                                                           | Minimum structured log level (`fatal`/`error`/`warn`/`info`/`debug`/`trace`)                           |
| `DATABASE_URL`                     | Yes                     | _(Supabase transaction pooler URI, port 6543, `pgbouncer=true&sslmode=require`)_ | Runtime Prisma connection string                                                                       |
| `DIRECT_URL`                       | For migrations          | _(Supabase direct/session URI, port 5432, `sslmode=require`)_                    | Direct PostgreSQL connection for `prisma migrate deploy`                                               |
| `JWT_ACCESS_SECRET`                | Yes                     | _(random ≥ 32 chars, unique)_                                                    | HS256 signing secret for access tokens                                                                 |
| `JWT_REFRESH_SECRET`               | Yes                     | _(random ≥ 32 chars, must differ from access secret)_                            | HS256 signing secret for refresh tokens                                                                |
| `JWT_ISSUER`                       | No                      | `twiggy-genie-x`                                                                 | JWT `iss` claim                                                                                        |
| `JWT_AUDIENCE`                     | No                      | `twiggy-genie-x-api`                                                             | JWT `aud` claim                                                                                        |
| `JWT_ACCESS_EXPIRES_IN`            | No                      | `15m`                                                                            | Short-lived access token lifetime                                                                      |
| `JWT_REFRESH_EXPIRES_IN`           | No                      | `7d`                                                                             | Refresh token lifetime (rotated & hashed with SHA-256 in DB)                                           |
| `TAX_RATE_BPS`                     | No                      | `500`                                                                            | Tax rate in basis points (`500` = 5%)                                                                  |
| `DELIVERY_FEE_BASE_PAISE`          | No                      | `3000`                                                                           | Base delivery fee in integer paise (₹30)                                                               |
| `DELIVERY_FEE_PER_KM_PAISE`        | No                      | `500`                                                                            | Per-km delivery fee in integer paise (₹5/km)                                                           |
| `FREE_DELIVERY_THRESHOLD_PAISE`    | No                      | `49900`                                                                          | Free delivery threshold in integer paise (₹499)                                                        |
| `PLATFORM_FEE_PAISE`               | No                      | `0`                                                                              | Platform fee in integer paise                                                                          |
| `AI_PROVIDER`                      | No                      | `gemini` (`none` for deterministic-only)                                         | Active AI provider adapter                                                                             |
| `AI_MODEL`                         | No                      | `gemini-2.0-flash`                                                               | LLM model name                                                                                         |
| `GEMINI_API_KEY`                   | If `AI_PROVIDER=gemini` | _(server-side secret only)_                                                      | Sent via `x-goog-api-key` header; never exposed to browser                                             |
| `AI_TIMEOUT_MS`                    | No                      | `12000`                                                                          | Provider timeout (ms)                                                                                  |
| `AI_MAX_RETRIES`                   | No                      | `2`                                                                              | Bounded retry attempts for transient `429`/`5xx`                                                       |
| `AI_INPUT_COST_PER_1M_USD`         | No                      | _(optional)_                                                                     | Optional token-cost telemetry                                                                          |
| `AI_OUTPUT_COST_PER_1M_USD`        | No                      | _(optional)_                                                                     | Optional token-cost telemetry                                                                          |
| `RECOMMENDATION_CACHE_TTL_SECONDS` | No                      | `300`                                                                            | In-memory recommendation cache TTL                                                                     |
| `WEATHER_PROVIDER`                 | No                      | `open_meteo` (`none` to disable)                                                 | Key-less weather provider (`0.1°` coordinate rounding)                                                 |
| `WEATHER_CACHE_TTL_SECONDS`        | No                      | `1800`                                                                           | Weather lookup cache TTL                                                                               |
| `SLOW_REQUEST_THRESHOLD_MS`        | No                      | `1500`                                                                           | Warn/slow-counter latency threshold (ms)                                                               |
| `SHUTDOWN_TIMEOUT_MS`              | No                      | `10000`                                                                          | Graceful HTTP drain timeout (ms)                                                                       |

## 2. Frontend Web App (`apps/web`)

Only `VITE_*`-prefixed variables are embedded into the public client bundle — **never put secrets in `VITE_*` variables**.

| Variable            | Required | Example                            | Purpose                          |
| ------------------- | -------- | ---------------------------------- | -------------------------------- |
| `VITE_API_BASE_URL` | Yes      | `https://<your-api-domain>/api/v1` | Production backend REST base URL |
| `VITE_APP_NAME`     | No       | `Twiggy Genie X`                   | Display title                    |

## 3. Generating Distinct JWT Secrets

```bash
openssl rand -hex 32   # run twice: once for JWT_ACCESS_SECRET, once for JWT_REFRESH_SECRET
```

## 4. Recommended Hosting Setup (Templates Included)

- **Backend + Remote MCP:** Render (`render.yaml`) — Node runtime, `healthCheckPath: /health/ready`, HTTPS enforced by platform.
- **Frontend SPA:** Vercel (`vercel.json`) — static build `apps/web/dist`, SPA rewrite fallback to `/index.html`.
- **Database:** Existing Supabase PostgreSQL project (do **not** reset; apply future migrations with `pnpm db:migrate:deploy`).
- **Backups & Recovery:** Enable automated daily backups / Point-in-Time Recovery (PITR) in Supabase dashboard and restrict network access / rotate database credentials immediately if ever exposed.

> **Deployment Status:** Live hosting credentials/accounts are not connected in this workspace, so deployment manifests (`render.yaml`, `vercel.json`) are prepared and live public deployment remains **pending**.
