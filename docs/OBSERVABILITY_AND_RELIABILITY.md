# Observability, Reliability & Performance — Twiggy Genie X (Phase 9.5)

## 1. Centralized Structured Logging

Implemented in `apps/api/src/observability/logger.ts` with zero external dependencies.

- **Log levels:** `DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL` (controlled via `LOG_LEVEL`, default `info`).
- **Formats:** JSON lines in production/test (`stdout` for `DEBUG`/`INFO`/`WARN`, `stderr` for `ERROR`/`FATAL`); concise human-readable lines when `NODE_ENV === 'development'`.
- **Fields:** `timestamp`, `level`, `service`, `environment`, `message`, and optional `requestId`, `correlationId`, `operation`, `durationMs`, `errorCode`, `meta`.
- **Deep secret redaction:** `redactValue` and `redactString` recursively redact sensitive keys (`password`, `passcode`, `passwd`, `secret`, `token`, `jwt`, `authorization`, `cookie`, `set-cookie`, `api-key`/`apiKey`, `database-url`/`databaseUrl`, `direct-url`, `credential`, `cvv`, `card-number`, `pan`, `upi`, `email`, `phone`, `line1`, `address`) and match inline string patterns (`Bearer ...`, JWTs, `postgres://` / `postgresql://` URIs, Google `AIza...` keys). Arrays are capped at 20 items and objects at recursion depth 4. Full request bodies are never logged.
- **Request correlation:** `apps/api/src/middleware/request-context.ts` validates/propagates `X-Request-Id` and `X-Correlation-Id` across every request and error response.

## 2. Global Error Handling

Implemented in `apps/api/src/middleware/error-handler.ts` (`createErrorHandler(logger, nodeEnv)`).

- Consistent `ApiResponse<never>` JSON envelope carrying `success: false`, `error: { code, message, details? }`, `requestId`, and `timestamp`.
- **Mappings:**
  - `HttpError` → configured status/code/message/details
  - `ZodError` → `400 VALIDATION_ERROR` with sanitized field-level `issues`
  - Prisma `P2002` → `409 CONFLICT`
  - Prisma `P2025` → `404 NOT_FOUND`
  - Prisma `P2003` → `400 INVALID_REFERENCE`
  - Prisma `P2024` → `503 SERVICE_BUSY`
  - Prisma `P1001`, `P1002`, `P1008`, `P1017` → `503 DATABASE_UNAVAILABLE`
  - Malformed JSON `SyntaxError` → `400 INVALID_JSON`
  - Unknown errors → `500 INTERNAL_SERVER_ERROR` with a generic safe message
- Stack traces are included **only** when `NODE_ENV === 'development'` and `statusCode >= 500`.
- `5xx` errors log at `ERROR`; `401`/`403`/`429` log at `WARN`.

## 3. API Metrics & Cardinality Protection

Implemented in `apps/api/src/observability/metrics.ts` (`ApiMetricsRegistry` + `createRequestMetricsMiddleware`).

- **Access control:** `GET /metrics` and `GET /api/v1/metrics` require a valid Bearer JWT with role `ADMIN` (`401` unauthenticated, `403` non-admin).
- **Per-route stats:** `count`, `errorCount` (`>= 500`), `timeoutCount` (`408`/`504`), `slowCount` (`>= SLOW_REQUEST_THRESHOLD_MS`, default `1500` ms), `avgMs`, `p50Ms`, `p95Ms`, `p99Ms`.
- **Totals:** `requests`, `errors`, `timeouts`, `slowRequests`, `rateLimitHits`, `uptimeSeconds`, `startedAt`.
- **Cardinality bounds:** `normalizeRouteTemplate` collapses UUIDs (`:id`), official IDs `R###`/`D####` (`:entityId`), confirmation IDs `cfm_*` (`:confirmationId`), and numeric path segments (`:num`). Query strings and request bodies are stripped. `/health*` and `/metrics` paths are excluded. Tracking is capped at `120` distinct routes and `200` rolling latency samples per route.
- **Request logging:** Non-health/metrics completions log at `INFO`, slow requests (`>= SLOW_REQUEST_THRESHOLD_MS`) and `429` responses log at `WARN`, and `5xx` responses log at `ERROR`.

## 4. Health, Liveness & Readiness Probes

Implemented in `apps/api/src/routes/health.ts` and mounted at both root and `/api/v1`.

| Endpoint                            | Purpose   | DB Check                  | Status Codes                                                                         |
| ----------------------------------- | --------- | ------------------------- | ------------------------------------------------------------------------------------ |
| `GET /health/live` (`/api/v1/...`)  | Liveness  | None                      | Always `200 OK` while process event loop responds                                    |
| `GET /health/ready` (`/api/v1/...`) | Readiness | `SELECT 1` (`3s` timeout) | `200 OK` when DB responds; `503` when DB unavailable (no internal error text leaked) |
| `GET /health` (`/api/v1/...`)       | Summary   | None                      | `200 OK` (backward-compatible Phase 1 contract)                                      |

Optional external dependencies (`aiProvider`, `weatherProvider`) report `ok` or `disabled` inside `/health/ready` without failing process readiness.

## 5. Rate Limiting & Abuse Protection

Implemented in `apps/api/src/middleware/rate-limit.ts` (`express-rate-limit`).

| Scope       | Limit         | Notes                                                   |
| ----------- | ------------- | ------------------------------------------------------- |
| `/api/v1`   | `120` / `60s` | General API protection                                  |
| `/auth`     | `20` / `15m`  | Brute-force protection                                  |
| `/mcp`      | `120` / `60s` | Applied inside `createMcpRouter`                        |
| `/checkout` | `40` / `60s`  | Strict action limiter (`createStrictActionRateLimiter`) |
| `/genie`    | `45` / `60s`  | Strict AI endpoint limiter                              |
| `/groups`   | `60` / `60s`  | Strict group-order limiter                              |

On limit breach (`429 TOO_MANY_REQUESTS`):

- Emits `Retry-After` header (seconds) and `draft-8` standard rate-limit headers.
- Returns `requestId` in the JSON error envelope.
- Logs a `WARN` event with a truncated SHA-256 `clientRef` hash (raw IPs are not logged) and increments `rateLimitHits` on `ApiMetricsRegistry` (for `/api/v1`, `/auth`, `/checkout`, `/genie`, and `/groups` limiters). Note: `mcpLimiter` inside `apps/api/src/mcp/router.ts` uses `createRateLimiter` directly and does not yet pass the `metrics.recordRateLimitHit` callback.
- **Limitation:** Stores counters in-memory per Node process (single-instance). Multi-instance deployments require a shared Redis store.

## 6. Bounded Retries, Timeouts & Background Tasks

Implemented in `apps/api/src/observability/retry.ts`.

- `withTimeout(operation, timeoutMs, label)` races an async call against an `.unref()` timer (minimum `50` ms) and clears the timer on settle.
- `withRetry(operation, options)` clamps `maxAttempts` to `1..5`, applies exponential backoff with up to `25%` jitter, respects `shouldRetry`, and uses `.unref()` timers. Intended only for idempotent operations (never order placement or non-idempotent writes).
- **Existing background / timer tasks audited:**
  - `createMcpRouter` runs a 5-minute `setInterval(...).unref()` sweep evicting MCP sessions idle beyond 30 minutes.
  - `RecommendationService` and `AnalyticsService` use in-memory per-user TTL caches invalidated synchronously on relevant mutations (`orders`, `groups`, `favorites`, `feedback`, `users`, `auth`).
  - `OpenMeteoWeatherProvider` caches key-less weather lookups with `0.1°` coordinate rounding and configurable TTL (`WEATHER_CACHE_TTL_SECONDS`).
- **Limitation:** All timers and caches live in-process; horizontally scaled replicas will not share cache invalidations or MCP session state.

## 7. Graceful Shutdown

Implemented in `apps/api/src/observability/shutdown.ts` and wired to `SIGINT` and `SIGTERM` in `apps/api/src/index.ts`.

- Idempotent guard ignores duplicate signals once shutdown starts.
- Stops accepting new connections and drains in-flight HTTP requests up to `SHUTDOWN_TIMEOUT_MS` (default `10_000` ms, floor `1000` ms).
- Runs `closeAllSessions()` on the MCP router (clearing active transports and interval cleanup).
- Disconnects Prisma via `disconnectPrisma()`.
- Logs initiation, any step error (`HTTP_CLOSE_ERROR`, `MCP_CLOSE_ERROR`, `DB_CLOSE_ERROR`, `SHUTDOWN_TIMEOUT`), and completion duration before calling `onComplete(exitCode)`.

## 8. Database Performance Review

Reviewed `database/prisma/schema.prisma` and repository query patterns:

- Existing composite and single-column indexes already cover the hot paths: `Order(userId, placedAt)`, `Order(restaurantId, status)`, `Order(status)`, `Notification(userId, readAt)`, `Notification(userId, createdAt)`, `GroupOrder(hostUserId, status)`, `GroupOrderItem(groupOrderId, userId, dishId)`, `FavoriteDish(userId, createdAt)`, `FavoriteRestaurant(userId, createdAt)`, `Dish(vegType, jainFriendly)`, `Dish(price)`, `Dish(rating)`, `Dish(spiceLevel)`, and `Restaurant` city/cuisine/rating fields.
- Group-order transactions explicitly bound wait/timeout via `GROUP_TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 }`.
- **Decision:** No speculative schema indexes or migrations were added in Phase 9.5. Any future index changes should be driven by `EXPLAIN ANALYZE` against production-scale query logs.

## 9. Frontend Reliability

- **`apps/web/src/components/layout/ErrorBoundary.tsx`:** Catches rendering crashes without exposing stack traces or internal exception messages; offers `Try again`, `Reload page`, and `Go home` actions while reassuring users that server-side data and cart remain safe.
- **`apps/web/src/lib/query-client.ts`:** `shouldRetryQuery` retries only idempotent reads on transient errors (`status === 0`, `408`, `429`, `>= 502`) up to 2 attempts with exponential backoff (capped at `4000` ms). Never retries `4xx` client errors or `REQUEST_CANCELLED`. `mutations: { retry: 0 }` is strictly preserved to protect checkout/cart/order idempotency.
- **`apps/web/src/components/layout/NetworkStatusBanner.tsx`:** Mounted in `App.tsx`; displays an accessible `role="alert"` offline indicator on `offline`/`online` browser events without clearing session, cart, or cached state.

## 10. Local Performance Baselines

Measured locally via `node bench95.mjs` (**NOT** production SLA claims — single dev workstation, warm JIT loop with 20 warmup iterations, zero network/DB I/O):

- **Environment:** Node `v22.18.0`, `win32 10.0.26300`, `x64`, `12` logical CPUs, `15.7` GB RAM.

| Workload                                        | Samples (`n`) | Avg (ms) | p50 (ms) | p95 (ms) | p99 (ms) | Throughput (ops/s) |
| ----------------------------------------------- | ------------: | -------: | -------: | -------: | -------: | -----------------: |
| `genie.classifyIntentDeterministic_5_prompts`   |           500 |   0.1867 |   0.1775 |   0.3366 |   0.4618 |              5,356 |
| `recommendation.rank_100_dishes_20_restaurants` |           200 |   0.3440 |   0.2770 |   0.6677 |   0.7934 |              2,907 |

`apps/web` Vite production bundle build completed in `7.28s`; Vite warned that the main entry chunk `index-*.js` is `565.13 kB` (`182.18 kB` gzip) and exceeds the `500 kB` chunk warning threshold. Route-level code splitting / `manualChunks` optimization is recommended as a follow-up.

## 11. Production Deployment Recommendations

1. **Centralized log shipping:** Collect JSON stdout/stderr into a log aggregator (e.g., CloudWatch, Loki, Datadog) with retention policies and alerting on `ERROR`/`FATAL` and `429` spikes.
2. **Distributed state for multi-instance scaling:** Back rate limiters, recommendation/analytics caches, and MCP session storage with Redis when running > 1 API replica.
3. **External uptime probes:** Point load balancers at `/health/live` (restart trigger) and `/health/ready` (traffic routing).
4. **Metrics scraping:** Poll `/metrics` from a dedicated least-privilege `ADMIN` service token or replace with OpenTelemetry/Prometheus export if multi-node aggregation is required.
5. **Secrets hygiene:** Store `DATABASE_URL`, `DIRECT_URL`, JWT secrets, and `GEMINI_API_KEY` in a managed secrets store; rotate the Supabase database password that was previously shared in chat.
6. **Frontend bundle splitting:** Split vendor libraries via Vite `manualChunks` to bring the main entry chunk below `500 kB`.
