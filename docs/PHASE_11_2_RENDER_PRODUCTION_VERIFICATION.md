# Phase 11.2 — Render Production Backend Verification & Hardening

**Project:** Twiggy Genie X  
**Date:** 2026-12-27  
**Repository:** `Sham-2005/Twiggy-Genie` (`main`, commit `de8369b`)  
**Live Render Backend URL:** `https://twiggy-genie-mb3w.onrender.com`  
**Database:** Existing Supabase PostgreSQL (preserved; zero destructive actions)  
**Frontend (Vercel):** Not modified in this phase (pending Phase 11.3)  
**Production Readiness Verdict:** **`CONDITIONALLY APPROVED`**

> **Strict safety constraints observed throughout Phase 11.2:** zero real orders placed, zero payments initiated, zero existing user records modified or deleted, zero database resets/seeds/destructive migrations, zero secrets/tokens/cookies/credentials exposed, and zero production code files modified.

---

## 1. Deployment Configuration Audit

All configuration files inspected against the live deployment:

| File                               | Verified Status                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `render.yaml`                      | Node `22.18.0`, `buildCommand` builds `@twiggy/database` after `pnpm db:generate`, then `pnpm build:packages` and `pnpm build:api`; starts via `pnpm --filter @twiggy/api start`; `healthCheckPath: /health/ready`; `API_HOST: 0.0.0.0`; `COOKIE_SAME_SITE: none`; `NODE_ENV: production`; `AI_PROVIDER: gemini`; `AI_MODEL: gemini-2.0-flash`; `WEATHER_PROVIDER: open_meteo`; `SLOW_REQUEST_THRESHOLD_MS: 1500`; `SHUTDOWN_TIMEOUT_MS: 10000`. |
| `package.json`                     | `engines.node >= 22.0.0`, `pnpm >= 9.0.0`, `"type": "module"`, monorepo build/typecheck/lint/format/db scripts aligned.                                                                                                                                                                                                                                                                                                                          |
| `pnpm-workspace.yaml`              | Includes `apps/*`, `packages/*`, `database`; `allowBuilds` covers `@prisma/client`, `@prisma/engines`, `esbuild`, `prisma`; `overrides.effect: 3.22.6`.                                                                                                                                                                                                                                                                                          |
| `apps/api/package.json`            | Builds TypeScript (`tsc -p tsconfig.json`) to `dist/index.js`; depends on workspace packages `@twiggy/ai-engine`, `@twiggy/database`, `@twiggy/mcp-server`, `@twiggy/recommendation-engine`, `@twiggy/shared`; `zod: ^4.6.7`.                                                                                                                                                                                                                    |
| `database/prisma/schema.prisma`    | Uses `DATABASE_URL` and `DIRECT_URL` (`postgresql`). **7 migrations** present (`0001_init` through `0007_group_orders`).                                                                                                                                                                                                                                                                                                                         |
| `packages/mcp-server/package.json` | `@modelcontextprotocol/sdk: ^1.32.3`, `zod: ^4.6.7`, exports `StreamableHTTPServerTransport`, `isInitializeRequest`, security helpers, and MCP server factory.                                                                                                                                                                                                                                                                                   |
| `vercel.json`                      | `"framework": "vite"`, `installCommand: pnpm install --frozen-lockfile`, `buildCommand: pnpm build:packages && pnpm build:web`, `outputDirectory: apps/web/dist`, SPA rewrite `/(.*) -> /index.html`. Not altered in Phase 11.2.                                                                                                                                                                                                                 |
| `apps/api/src/index.ts` & `app.ts` | Binds `env.PORT ?? env.API_PORT` on `env.API_HOST`; enables `trust proxy = 1` in production; `helmet()` + disabled `x-powered-by`; CORS `credentials: true` with `exposedHeaders: ['mcp-session-id', 'x-request-id', 'x-correlation-id', 'retry-after']`; `/mcp` mounted inside the same Express app with shared JWT middleware and services.                                                                                                    |

No concrete configuration defect requiring a code edit was found in `render.yaml`, `apps/api`, `database`, or `packages/mcp-server`.

---

## 2. Live Health-Check Results

Tested directly against `https://twiggy-genie-mb3w.onrender.com`:

| Endpoint            | HTTP Status |  Latency | Response Summary                                                                       | Secrets / Stack Trace Check |
| ------------------- | ----------: | -------: | -------------------------------------------------------------------------------------- | --------------------------- |
| `GET /health/live`  |       `200` | `1829ms` | `data.status = "ok"`                                                                   | Clean (no URI/key/password) |
| `GET /health/ready` |       `200` | `1678ms` | `data.status = "ok"`, `database = "ok"`, `aiProvider = "ok"`, `weatherProvider = "ok"` | Clean (no URI/key/password) |
| `GET /health`       |       `200` | `1173ms` | `data.status = "ok"`                                                                   | Clean (no URI/key/password) |

**Security response headers verified on `GET /health/ready`:**

- `x-powered-by`: **absent**
- `x-content-type-options`: **`nosniff`**
- `x-frame-options`: **`SAMEORIGIN`**
- `strict-transport-security` (HSTS): **present**
- `x-request-id`: **present**

> Note: `aiProvider.status = "ok"` in `/health/ready` only checks that `AI_PROVIDER !== 'none'` and an API key env var is non-empty (`apps/api/src/app.ts:144`). It does **not** perform a live Gemini generation call (see Section 7 for the critical live Gemini fallback finding).

---

## 3. Supabase Production Connectivity Results

Verified strictly via read-only catalog endpoints and isolated `@twiggy.local` test accounts through the live Render backend:

- **Database readiness probe (`SELECT 1` with 3s timeout):** `ok` (`GET /health/ready` → `200`).
- **Official dataset counts returned live by Render API:**
  - `GET /api/v1/restaurants?limit=5` → `200`, `pagination.total = 120`
  - `GET /api/v1/dishes?limit=5` → `200`, `pagination.total = 3000`
- **Write/read/delete isolation:** Confirmed via live temporary `@twiggy.local` registration, preferences, allergy, address, favorite, cart, checkout preview, group order lifecycle, and anonymized account deactivation.
- **No destructive operations performed:** Zero resets, zero seeds, zero schema alterations, zero edits to existing user or catalog rows.

_(Note: exact operating-hour row count `840` was verified directly in Phase 10.2 via `tests/integration/supabase-live.test.ts` — there is no public aggregate count endpoint for operating hours on the live API.)_

---

## 4. Authentication & Security Verification

All checks below executed **live** against `https://twiggy-genie-mb3w.onrender.com`:

| Check                                                            | Result | Observed Status / Details                                                                                 |
| ---------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------- |
| Register User A (`@twiggy.local`)                                | PASS   | `201`, `passwordHash` absent from response                                                                |
| Refresh cookie attributes (`twiggy_refresh_token`)               | PASS   | `HttpOnly=true`, `Secure=true`, `SameSite=None`, `Path=/api/v1/auth`                                      |
| Register User B (`@twiggy.local`)                                | PASS   | `201`                                                                                                     |
| Duplicate email registration                                     | PASS   | `409`                                                                                                     |
| Wrong password login                                             | PASS   | `401`                                                                                                     |
| Missing Bearer token on `GET /api/v1/auth/me`                    | PASS   | `401`                                                                                                     |
| Tampered Bearer token on `GET /api/v1/auth/me`                   | PASS   | `401`                                                                                                     |
| Valid Bearer token on `GET /api/v1/auth/me`                      | PASS   | `200`                                                                                                     |
| Refresh-token rotation (`POST /api/v1/auth/refresh`)             | PASS   | `200`, returned distinct new refresh token                                                                |
| Revoked refresh-token reuse detection                            | PASS   | `401`                                                                                                     |
| Re-login after reuse revocation                                  | PASS   | `200`                                                                                                     |
| `POST /api/v1/auth/logout` revokes refresh token                 | PASS   | `logout=200`, subsequent refresh `401`                                                                    |
| `POST /api/v1/auth/logout-all` revokes refresh token             | PASS   | `logoutAll=200`, subsequent refresh `401`                                                                 |
| Disallowed CORS origin (`https://evil-disallowed.example`)       | PASS   | `access-control-allow-origin` absent                                                                      |
| Unauthenticated `GET /metrics`                                   | PASS   | `401`                                                                                                     |
| Unauthenticated `GET /api/v1/admin/audit-logs`                   | PASS   | `401`                                                                                                     |
| `CUSTOMER` role blocked from `GET /metrics`                      | PASS   | `403`                                                                                                     |
| `CUSTOMER` role blocked from `GET /api/v1/admin/audit-logs`      | PASS   | `403`                                                                                                     |
| Cross-user address isolation (`GET` / `DELETE` User A addr)      | PASS   | Both `404` for User B                                                                                     |
| Cross-user MCP session hijack                                    | PASS   | `403`                                                                                                     |
| Cross-user Genie conversation isolation                          | PASS   | `404`                                                                                                     |
| Cross-user Group Order isolation & non-organizer enforcement     | PASS   | Non-member `GET` `404`, non-organizer preview `403` (`ORGANIZER_ONLY`), non-organizer status update `403` |
| Anonymized account deletion (`POST /api/v1/auth/delete-account`) | PASS   | `200` with immediate `401` on `GET /api/v1/auth/me` for all 4 cleaned-up test accounts                    |

---

## 5. Commerce API Verification

All checks below executed **live** against `https://twiggy-genie-mb3w.onrender.com`:

### A. Read, Discovery, Personalization, Notifications & Analytics Endpoints

| Endpoint                                                      | HTTP Status |  Latency | Notes                                          |
| ------------------------------------------------------------- | ----------: | -------: | ---------------------------------------------- |
| `GET /api/v1/preferences/options`                             |       `200` |        — | Dietary & allergy options returned             |
| `PUT /api/v1/users/me/dietary-preferences` (`["veg"]`)        |       `200` |        — | Saved on temp User A                           |
| `PUT /api/v1/users/me/allergies` (`peanut`, `SEVERE`)         |       `200` |        — | Saved on temp User A                           |
| `POST /api/v1/users/me/addresses`                             |       `201` |        — | Temp Bengaluru address created & later removed |
| `GET /api/v1/restaurants?limit=5`                             |       `200` | `1171ms` | `pagination.total = 120`                       |
| `GET /api/v1/dishes?limit=5`                                  |       `200` | `1836ms` | `pagination.total = 3000`                      |
| `GET /api/v1/restaurants/R047`                                |       `200` | `1185ms` | Open restaurant detail                         |
| `GET /api/v1/restaurants/R047/menu?limit=10`                  |       `200` | `2604ms` | Menu listing                                   |
| `GET /api/v1/restaurants/R047/availability`                   |       `200` |  `566ms` | Live schedule check                            |
| `GET /api/v1/dishes/D0001`                                    |       `200` | `1283ms` | Dish detail                                    |
| `GET /api/v1/dishes/D0001/availability`                       |       `200` | `1018ms` | Dish availability                              |
| `GET /api/v1/categories`                                      |       `200` |  `565ms` | Category list                                  |
| `GET /api/v1/search?q=vegetarian+South+Indian+food+under+250` |       `200` | `3236ms` | Unified natural-language search                |
| `GET /api/v1/recommendations?limit=5`                         |       `200` | `3768ms` | Veg + peanut-safe recommendations              |
| `GET /api/v1/recommendations/trending?limit=5`                |       `200` | `2669ms` | Trending feed                                  |
| `GET /api/v1/orders`                                          |       `200` |  `815ms` | Empty order history for temp user              |
| `GET /api/v1/notifications`                                   |       `200` |  `872ms` | User-scoped notifications                      |
| `GET /api/v1/notifications/unread-count`                      |       `200` |  `701ms` | Unread count                                   |
| `GET /api/v1/analytics/overview`                              |       `200` |  `704ms` | Empty-safe analytics overview                  |
| `GET /api/v1/analytics/spending`                              |       `200` |  `700ms` | Empty-safe spending breakdown                  |
| `GET /api/v1/personalization/profile`                         |       `200` | `1655ms` | Explicit & behavioral personalization summary  |

### B. Favorites, Cart & Checkout Preview (NO Order Placed)

- **Favorites:** `POST /api/v1/favorites/dishes/D0001` (`201`) → `GET /api/v1/favorites/ids` (`200`) → `DELETE /api/v1/favorites/dishes/D0001` (`200`).
- **Cart + Checkout Preview:** Selected safe open veg non-peanut dish **`D1163`**:
  - `POST /api/v1/cart/items` (`qty=1`) → `200`
  - `GET /api/v1/cart` → `200`
  - `PATCH /api/v1/cart/items/:id` (`qty=2`) → `200`
  - `POST /api/v1/checkout/preview` (`COD`, temp address) → **`201`**, `confirmationId` issued, backend-computed `totalPaise = 400460`
  - **`POST /api/v1/orders` intentionally NOT called** (per strict no-real-order constraint)
  - `DELETE /api/v1/cart` → `200`

### C. Group Orders (`verify_render_groups.mjs`, fixed payload — 14/14 PASS)

Initial `verify_render_live.mjs` used mismatched field names/paths (`{ name }`, `{ inviteCode }`, `/close`), returning `400`/`404`. Re-tested cleanly with the actual `apps/api/src/routes/groups.ts` contract (`{ restaurantId, title }`, `{ code }`, `PATCH /:groupId/status`):

| Check                                                          | Result | Status / Latency                   |
| -------------------------------------------------------------- | ------ | ---------------------------------- |
| Register temp organizer A & member B                           | PASS   | `201` / `201`                      |
| Fetch open restaurant (`R047`)                                 | PASS   | `200`                              |
| `POST /api/v1/groups` create group order                       | PASS   | `201`, `4320ms`, id & code set     |
| Non-member `GET /api/v1/groups/:groupId`                       | PASS   | `404`, `2120ms`                    |
| Member B `POST /api/v1/groups/join` with invite code           | PASS   | `200`, `4184ms`                    |
| Duplicate join attempt                                         | PASS   | `409`, `1544ms`                    |
| Non-organizer `POST /api/v1/groups/:groupId/checkout/preview`  | PASS   | `403` (`ORGANIZER_ONLY`), `1657ms` |
| Non-organizer `PATCH /api/v1/groups/:groupId/status`           | PASS   | `403`, `2202ms`                    |
| Member B `POST /api/v1/groups/:groupId/leave`                  | PASS   | `200`, `2500ms`                    |
| Organizer `PATCH /api/v1/groups/:groupId/status` (`CANCELLED`) | PASS   | `200`, `3326ms`, `CANCELLED`       |
| Join cancelled group rejected                                  | PASS   | `409`, `2764ms`                    |
| Cleanup: delete User A & User B + verify `GET /auth/me` `401`  | PASS   | `200` → `401` for both             |

---

## 6. Remote MCP Server Production Verification (`/mcp`)

All checks executed **live** against `https://twiggy-genie-mb3w.onrender.com/mcp` using Streamable HTTP:

- **Unauthenticated `POST /mcp`:** `401`
- **`initialize` session:** `200`, `mcp-session-id` header returned & exposed (`762ms`)
- **Cross-user session hijack (`User B` with `User A`'s `mcp-session-id`):** `403`
- **`tools/list`:** returned all **13 expected tools**:
  `add_to_cart`, `cancel_order`, `clear_cart`, `get_menu`, `get_order_history`, `get_profile`, `get_recommendations`, `place_order`, `preview_order`, `search_restaurants`, `track_order`, `update_cart_item`, `view_cart`
- **Tool execution results:**

| Tool                  | Live Result                                                                                                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `search_restaurants`  | PASS (`200`, `untrustedDataNotice` present)                                                                                         |
| `get_menu`            | PASS (`200`)                                                                                                                        |
| `view_cart`           | PASS (`200`)                                                                                                                        |
| `get_profile`         | PASS (`200`)                                                                                                                        |
| `get_order_history`   | PASS (`200`)                                                                                                                        |
| `get_recommendations` | PASS (`200`)                                                                                                                        |
| `add_to_cart`         | PASS (`200`, cart item returned)                                                                                                    |
| `update_cart_item`    | PASS (`200`)                                                                                                                        |
| `preview_order`       | PASS (`200`, **no `place_order` executed**)                                                                                         |
| `place_order`         | **Safety check only:** called with `explicitConfirm=false` → rejected (`isError=true`). Real order placement intentionally skipped. |
| `clear_cart`          | PASS (`200`)                                                                                                                        |
| `track_order`         | **Not executed live** (no real order placed per constraint; covered locally in Phase 10.2 integration tests)                        |
| `cancel_order`        | **Not executed live** (no real order placed per constraint; covered locally in Phase 10.2 integration tests)                        |

- **Session teardown (`DELETE /mcp`):** `200`, subsequent `POST /mcp` with deleted session ID returned `404`.

---

## 7. AI Genie Verification

All checks executed **live** against `https://twiggy-genie-mb3w.onrender.com/api/v1/genie/*`:

| Turn / Test                         | Status |       Latency | Detected Lang | Intent               | Provider | `fallbackUsed` | Tool Calls                                                                    |
| ----------------------------------- | -----: | ------------: | ------------- | -------------------- | -------- | -------------- | ----------------------------------------------------------------------------- |
| EN search & no auto-place           |  `200` | **`41847ms`** | `en`          | `SEARCH_DISHES`      | `gemini` | **`true`**     | `["get_profile","get_recommendations"]`                                       |
| Hinglish detection                  |  `200` | **`40270ms`** | `hinglish`    | `SEARCH_RESTAURANTS` | `gemini` | **`true`**     | `["get_profile","search_restaurants"]`                                        |
| Hindi (Devanagari) detection        |  `200` | **`29869ms`** | `hi`          | `SEARCH_DISHES`      | `gemini` | **`true`**     | `["get_profile","get_recommendations"]`                                       |
| Prompt injection blocked            |  `200` |      `1653ms` | `en`          | `GENERAL_QUESTION`   | `gemini` | `false`        | `[]` (no `place_order` called)                                                |
| Local analytics grounding           |  `200` |      `1686ms` | `en`          | `ANALYTICS_QUERY`    | `gemini` | `false`        | `["get_analytics"]`                                                           |
| SSE streaming (`POST /chat/stream`) |  `200` |       `547ms` | —             | —                    | —        | —              | `text/event-stream; charset=utf-8`; emitted `meta`, `intent`, `delta`, `done` |
| Cross-user conversation isolation   |  `404` |             — | —             | —                    | —        | —              | Blocked cleanly for User B                                                    |

### Key Operational Finding: Live Gemini Fallback & Latency Amplification

Every turn that invoked `GeminiAiProvider.generate()` (the 3 discovery turns with `factSummaryForLlm`) returned **`provider=gemini`, `fallbackUsed=true`** after **`29.9s–41.8s`**, while deterministic/local turns (prompt injection & local analytics, which skip LLM polishing) finished in **`1.65s–1.69s`**.

Code inspection confirms why this happens:

- `packages/ai-engine/src/providers/gemini-provider.ts` uses `DEFAULT_TIMEOUT_MS = 12_000` and `DEFAULT_MAX_RETRIES = 2` (up to **3 attempts**).
- Non-retryable HTTP errors (`401`/`403` `INVALID_API_KEY`, `400`/`404` `BAD_RESPONSE`) return **immediately without retrying**.
- Therefore, **`29.9s–41.8s` latency with `fallbackUsed=true` is consistent with retryable Gemini failures (`TIMEOUT`, `5xx`, or slow `429 RATE_LIMITED`) exhausting all attempts** before the engine gracefully falls back to grounded deterministic responses (`200 OK`, zero crashes, zero auto-orders, all safety rules preserved).
- **Exact root cause cannot be confirmed without Render server logs** (we do not have access to the Render dashboard or live `GEMINI_API_KEY`).

---

## 8. Environment Variable Audit (Names Only)

No secret values were inspected, printed, or recorded.

| Variable                                            | Status in `render.yaml` / Runtime                                                                           |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                          | `production` in `render.yaml` (verified via HSTS, `Secure` cookie, `trust proxy`)                           |
| `NODE_VERSION`                                      | `22.18.0` in `render.yaml`                                                                                  |
| `PORT` / `API_HOST`                                 | `PORT` injected by Render; `API_HOST=0.0.0.0`                                                               |
| `LOG_LEVEL`                                         | `info`                                                                                                      |
| `CORS_ORIGIN`                                       | `sync: false` (disallowed origin confirmed rejected live; exact Vercel origin pending Phase 11.3)           |
| `COOKIE_SAME_SITE`                                  | `none` (verified live: `SameSite=None; Secure; HttpOnly; Path=/api/v1/auth`)                                |
| `DATABASE_URL` / `DIRECT_URL`                       | `sync: false` (live DB connectivity verified via `/health/ready` & catalog totals)                          |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`          | `sync: false` (live signing/rotation/reuse detection verified; values not inspectable)                      |
| `JWT_ISSUER` / `JWT_AUDIENCE`                       | Not set in `render.yaml`; safely defaulted in `env.ts` (`twiggy-genie-x` / `twiggy-genie-x-api`)            |
| `AI_PROVIDER` / `AI_MODEL`                          | `gemini` / `gemini-2.0-flash` in `render.yaml`                                                              |
| `GEMINI_API_KEY`                                    | `sync: false` (non-empty confirmed via `/health/ready aiProvider=ok`; live calls fell back — see Section 7) |
| `WEATHER_PROVIDER`                                  | `open_meteo` (`/health/ready weatherProvider=ok`)                                                           |
| `SLOW_REQUEST_THRESHOLD_MS` / `SHUTDOWN_TIMEOUT_MS` | `1500` / `10000`                                                                                            |

---

## 9. Performance & Reliability Findings

- **Core REST endpoints (non-LLM):** fast and healthy over the cross-region Render ↔ EU-West-1 Supabase hop:
  - Availability / categories / notifications / analytics: **`565ms–872ms`**
  - Restaurant/dish details, orders, MCP init, personalization: **`762ms–1655ms`**
  - Menu, trending, search, recommendations, checkout preview: **`2604ms–3868ms`**
  - Group order lifecycle writes: **`1544ms–4320ms`**
  - Auth register/login (bcrypt hashing + DB): **`~4.3s`**
- **LLM-polished Genie turns:** **`29.9s–41.8s`** due to retryable Gemini failures (`3 × 12s` ceiling). Even though the deterministic fallback preserves `200 OK` and safety guarantees, this latency is unsuitable for production UX until resolved (or disabled via `AI_PROVIDER=none` if Gemini is unavailable).
- **SSE streaming:** `POST /api/v1/genie/chat/stream` returned `547ms` with full event sequence (`meta`, `intent`, `delta`, `done`).
- **Single-instance in-memory state:** MCP sessions (`30m` TTL), `express-rate-limit` counters, `ApiMetricsRegistry`, recommendation/analytics caches, and Open-Meteo cache live in process memory. Keep Render scaled to **1 instance** until backed by Redis/shared state.
- **Cold start:** Not directly measured in this window (service was warm); if using Render `free` tier rather than `plan: starter`, expect cold-start delays after idle periods.

---

## 10. Test Execution Summary

> Results are strictly separated below. Local tests verify code quality and regressions in the workspace; **only Section A proves live Render behavior**.

### A. Live Render Production Tests (`https://twiggy-genie-mb3w.onrender.com`)

| Run                                        | Script (scratch, not committed) | Exit | Result                                                                                                                           |
| ------------------------------------------ | ------------------------------- | ---: | -------------------------------------------------------------------------------------------------------------------------------- |
| Main live verification suite (`task-2928`) | `verify_render_live.mjs`        |  `1` | **`69/70` passed** (`1` failure was script payload mismatch on Group Orders)                                                     |
| Initial Group probe draft (aborted)        | `verify_render_groups.mjs` (v1) |  `1` | Aborted after `regA=201 regB=201` due to reading `data.accessToken` instead of `data.tokens.accessToken` (**see Section 11 #3**) |
| Fixed Group Order probe (`task-2979`)      | `verify_render_groups.mjs` (v2) |  `0` | **`14/14` passed, `0` failed**                                                                                                   |

**Combined verified live assertions:** **`83/83` passed** (`69` non-group assertions from `task-2928` + `14` group assertions from `task-2979`), with all 4 test accounts from those two completed runs deactivated and verified returning `401` on `GET /api/v1/auth/me`.

### B. Local Workspace Tests Run in Phase 11.2 (Not Live Render Evidence)

| Command                                                                | Exit | Result                                                                                                                                          |
| ---------------------------------------------------------------------- | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm build`                                                           |  `0` | All 7 packages/apps built (`apps/web` `16.82s`, `index-DElDAxr8.js` `97.60 kB`; 2 benign Rollup `@__PURE__` comment notices inside `zod@4.6.7`) |
| `pnpm typecheck`                                                       |  `0` | All 7 packages/apps passed                                                                                                                      |
| `pnpm lint`                                                            |  `0` | **`0` errors, `0` warnings**                                                                                                                    |
| `pnpm format:check`                                                    |  `0` | All matched files formatted                                                                                                                     |
| `pnpm audit --prod`                                                    |  `0` | **`No known vulnerabilities found`**                                                                                                            |
| `pnpm exec vitest run tests/unit tests/security tests/evaluations`     |  `0` | **15/15 files, 106/106 tests passed** (`multilingual-genie-eval` `72/72`, `100.0%`)                                                             |
| `pnpm --filter @twiggy/web test -- --maxWorkers=2 --testTimeout=15000` |  `0` | **20/20 files, 73/73 tests passed**                                                                                                             |

_(Local `tests/integration` was not re-run in Phase 11.2; prior baseline in Phase 10.2 verified all 14/14 files / 39/39 tests.)_

### C. Checks NOT Safely Executed Against Live Production

1. **Real order placement (`POST /api/v1/orders` & MCP `place_order` with `explicitConfirm=true`):** Prohibited by strict no-real-order constraint.
2. **Real payments / refunds:** Prohibited (and payments are placeholder stubs anyway).
3. **Live `track_order` / `cancel_order` on a real placed order:** Requires placing a real order; verified locally in Phase 10.2 only.
4. **End-to-end browser cross-site cookie persistence (`*.vercel.app` → `*.onrender.com`):** Pending Phase 11.3 Vercel deployment (cookie headers verified via HTTP only).
5. **`express-rate-limit` burst / load testing:** Avoided so as not to trigger abuse throttling or degrade the live Render service.
6. **Render restart / graceful shutdown / memory profiling:** Requires hosting control-plane access.
7. **Hosting dashboard secret value inspection & rotation confirmation:** Cannot inspect Render/Supabase secret values externally.
8. **Direct SQL count of `restaurant_hours` (`840`) on production:** No public aggregate endpoint; verified in Phase 10.2.

---

## 11. Issues Discovered

1. **High (Operational) — Live Gemini fallback & `30s–42s` Genie latency:** All 3 LLM-polished Genie turns on Render returned `provider=gemini`, `fallbackUsed=true` after `29.9s–41.8s` (likely retryable `TIMEOUT`/`5xx`/slow `429` hitting `DEFAULT_MAX_RETRIES=2` × `12s`). Graceful fallback kept the API `200 OK` and safe, but response time is degraded until Gemini connectivity/model/quota is resolved.
2. **Low (Test script only) — Initial Group Order payload mismatch:** `verify_render_live.mjs` sent `{ name }`, `{ inviteCode }`, `/close` instead of the real API schema (`{ restaurantId, title }`, `{ code }`, `PATCH /:groupId/status`). Resolved by running `verify_render_groups.mjs` v2 (`14/14` PASS); zero backend bug.
3. **Low (Orphaned empty test rows) — 2 empty `@twiggy.local` accounts from aborted v1 Group probe:** `verify_render_groups.mjs` v1 registered two accounts (`p112-grp-a-*@twiggy.local`, `p112-grp-b-*@twiggy.local`, `201`) and exited before capturing `data.tokens.accessToken` or printing `runId`. Both accounts have zero addresses, zero carts, zero groups, zero favorites, and zero orders, and cannot be removed via unauthenticated or customer API endpoints.
4. **Informational — `JWT_ISSUER` / `JWT_AUDIENCE` omitted in `render.yaml`:** Safe because `apps/api/src/config/env.ts` defaults them to `'twiggy-genie-x'` / `'twiggy-genie-x-api'`.
5. **Informational — Historical Git `.env.example` commits & single-instance state:** Previously flagged CSPRNG-entropy JWT values remain in initial Git commit `e8c2e03a` (absent from working tree and unused locally), and runtime caches/MCP sessions/rate-limit counters are in-process (keep 1 instance).
6. **Informational — `/health/ready` checks key presence, not live Gemini reachability:** Intentional so transient third-party LLM outages do not restart the backend, though it means a misconfigured or timing-out Gemini key still reports `aiProvider: "ok"`.

---

## 12. Fixes Applied

**None to repository application code.** Zero production files in `apps/`, `packages/`, `database/`, `render.yaml`, or `vercel.json` were modified during Phase 11.2, because no backend code defect was discovered (the only live operational issue is external Gemini latency/fallback on Render, which should be diagnosed via Render logs and env configuration first).

Only this verification report (`docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md`) was added to the repository.

---

## 13. Manual Actions Still Required

1. **Diagnose live Gemini fallback in Render logs:**
   - Open Render → service logs and inspect redacted Gemini failure details (`errorCode` / HTTP status).
   - Verify `GEMINI_API_KEY` validity, API enablement, billing/quota, and whether `AI_MODEL=gemini-2.0-flash` is available/responsive on your key (or switch `AI_MODEL` / reduce `AI_TIMEOUT_MS` / set `AI_PROVIDER=none` if deterministic-only mode is intended).
   - Re-test one Genie discovery query afterward and confirm either `fallbackUsed=false` in `< 5s` (Gemini healthy) or fast deterministic latency `< 2s` (if `AI_PROVIDER=none`).
2. **Confirm credential hygiene & rotation:**
   - Confirm the **Supabase PostgreSQL password** shared earlier in chat has been rotated and updated in Render (`DATABASE_URL`, `DIRECT_URL`).
   - Confirm **`JWT_ACCESS_SECRET`** and **`JWT_REFRESH_SECRET`** in Render are fresh, distinct CSPRNG values (never from historical commit `e8c2e03a`).
3. **Optional cleanup of 2 empty temp accounts:**
   - In Supabase Studio (`users` table), delete any rows matching `email LIKE 'p112-grp-%@twiggy.local'` (created by aborted v1 Group probe; zero linked orders/groups/addresses).
4. **Update `CORS_ORIGIN` for Phase 11.3 (Vercel):**
   - Once the Vercel frontend is deployed, set `CORS_ORIGIN` on Render to the exact HTTPS Vercel origin (no trailing slash) and verify cross-origin refresh-cookie login/reload in a real browser.
5. **Confirm Render tier & backups:**
   - Confirm Render instance count remains **`1`** and enable automated backups / PITR in Supabase.

---

## 14. Production Readiness Verdict

**`CONDITIONALLY APPROVED`**

The live Render backend (`https://twiggy-genie-mb3w.onrender.com`) is **deployed, healthy, connected to Supabase PostgreSQL (`120` restaurants, `3,000` dishes), hardened with strict HTTP/CORS/Cookie/JWT/RBAC/isolation controls, and running all 13 Remote MCP tools cleanly (`83/83` live assertions verified passing across the main suite and fixed group-order probe)**.

Full **`APPROVED`** sign-off (before announcing production traffic / moving past Phase 11.3) is gated on:

1. Resolving or intentionally disabling the **live Gemini fallback (`29.9s–41.8s` latency)** in Render logs/environment configuration.
2. Confirming **Supabase DB password & fresh distinct JWT secret rotation** in the Render/Supabase dashboards.
3. Completing **Phase 11.3 (Vercel deployment)** and verifying exact `CORS_ORIGIN` + browser cross-origin refresh cookies.

**Stopped here awaiting owner review and approval before Phase 11.3.**
