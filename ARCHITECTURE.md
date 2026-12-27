# Twiggy Genie X — System Architecture

> Comprehensive architectural reference for **Twiggy Genie X** (Round-2 compliance edition). For focused operational details, see [docs/API.md](docs/API.md), [docs/MCP.md](docs/MCP.md), [docs/SECURITY.md](docs/SECURITY.md), and [docs/OBSERVABILITY_AND_RELIABILITY.md](docs/OBSERVABILITY_AND_RELIABILITY.md).

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
  Browser["User Browser (React 19 + Vite 6)\nhttps://twiggy-genie-liart-eta.vercel.app"]
  McpClient["External MCP Client / Evaluator\n(Streamable HTTP)"]
  Api["Express 5 API + MCP Server\nhttps://twiggy-genie-mb3w.onrender.com"]
  EvalRoute["POST /api/eval/token\n(Isolated CUSTOMER provisioning)"]
  Mcp["Remote MCP Router\n(/mcp — 13 typed tools)"]
  Genie["Hybrid AI Genie\n(@twiggy/ai-engine)"]
  Rec["Recommendation Engine\n(@twiggy/recommendation-engine)"]
  Db["Supabase PostgreSQL\n(Prisma 6 ORM)"]
  Gemini["Google Gemini API\n(optional, server-only)"]
  Meteo["Open-Meteo Weather\n(optional, key-less)"]

  Browser -->|"HTTPS JSON / SSE + Bearer JWT + HttpOnly Cookie"| Api
  McpClient -->|"POST /api/eval/token"| EvalRoute
  EvalRoute -->|"HS256 Access JWT"| McpClient
  McpClient -->|"Bearer JWT + mcp-session-id"| Mcp
  Api --> Mcp
  Api --> Genie
  Api --> Rec
  Genie -->|"Shared Service Adapter (no duplicated logic)"| Mcp
  Genie -.->|"Fact-grounded polish only"| Gemini
  Rec -.->|"0.1° rounded coords, 30m TTL"| Meteo
  Api -->|"Parameterized Prisma queries"| Db
```

All core business logic resides in reusable backend services inside `apps/api/src/services/`, called uniformly by REST routes (`/api/v1/*`), the Remote MCP server (`/mcp`), the Hybrid AI Genie (`@twiggy/ai-engine`), and the evaluation token endpoint (`/api/eval/token`).

### Monorepo Workspace Layout

| Workspace                        | Responsibility                                                                                                                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                       | React 19, Vite 6, Tailwind CSS v4, React Router 7, Zustand, TanStack Query, Leaflet maps, Web Speech voice UI, analytics dashboard                                                             |
| `apps/api`                       | Express 5 REST API, auth/JWT/RBAC, commerce/cart/checkout/order/group/analytics/favorites/notifications services, `/api/eval/token`, `/mcp`, structured logging, `/metrics`, graceful shutdown |
| `packages/shared`                | Shared DTOs, constants (`API_BASE_PATH`), pagination/error envelopes, `Result` helpers                                                                                                         |
| `packages/ai-engine`             | Prompt-injection defense, EN/HI/Hinglish language detector, deterministic NLU, grounding validator, provider-independent LLM interface (`GeminiAiProvider`, `NullAiProvider`)                  |
| `packages/mcp-server`            | `@modelcontextprotocol/sdk@1.32.3` server registering 13 typed tools, Zod schemas, catalog text sanitization, untrusted-data framing                                                           |
| `packages/recommendation-engine` | Safety-first dietary/allergen filters, hybrid weighted scoring, recency decay, meal-slot/season/weather context scoring, deterministic confidence                                              |
| `database`                       | Prisma 6 schema, migrations `0001_init`–`0007_group_orders`, idempotent official dataset seed (`120` restaurants, `3,000` dishes, `840` operating-hour rows)                                   |

---

## 2. Frontend / Backend Communication

- **Hosting boundary:** React SPA on Vercel (`https://twiggy-genie-liart-eta.vercel.app`) communicates with Express API on Render (`https://twiggy-genie-mb3w.onrender.com`) strictly over HTTPS.
- **Configuration:** Frontend reads `VITE_API_BASE_URL` (`https://twiggy-genie-mb3w.onrender.com/api/v1`); backend allows only origins configured in `CORS_ORIGIN` with `credentials: true` and `exposedHeaders: ['mcp-session-id', 'x-request-id', 'x-correlation-id', 'retry-after']`.
- **State & transport:**
  - Short-lived HS256 **access tokens** live strictly in browser memory (never `localStorage`).
  - Long-lived **refresh tokens** ride in `HttpOnly; Secure; SameSite=None; Path=/api/v1/auth` cookies.
  - AI Genie uses **Server-Sent Events (`POST /api/v1/genie/chat/stream`)** emitting `meta`, `intent`, `tool_start`, `tool_end`, `delta`, `error`, and `done`.
  - TanStack Query handles cache invalidation with safe read-only retries (`mutations: retry 0`).
  - Reverse proxy awareness: `app.set('trust proxy', 1)` in production keeps client IP rate limiting accurate behind Render's TLS terminator.

---

## 3. Supabase / PostgreSQL / Prisma Architecture

- **Provider:** Supabase PostgreSQL accessed via **Prisma 6 ORM** (`@twiggy/database`).
- **Dual connection strings:**
  - `DATABASE_URL`: Supabase transaction pooler URI (`pgbouncer=true&sslmode=require`) for runtime API traffic.
  - `DIRECT_URL`: Direct/session URI used exclusively by Prisma CLI migrations (`pnpm db:migrate:deploy`).
- **Schema & migrations:** Normalized models covering users, profiles, addresses, dietary preferences, allergies, restaurants, operating hours, categories, dishes, ingredients, allergens, carts, orders, order status history, checkout confirmations, coupons, conversations, messages, group orders, favorites, notifications, refresh tokens, and audit logs across **7 migrations** (`0001_init` through `0007_group_orders`).
- **Dataset integrity:** Official `twiggy_genie_v1` dataset preserves original IDs (`R001`–`R120`, `D0001`–`D3000`, `840` weekly operating-hour records) and is seeded idempotently with zero duplication.
- **Security:** Every query is parameterized through Prisma; every user-owned table filters explicitly by authenticated `userId`.

---

## 4. JWT Authentication & Evaluation Token Flow

- **Password hashing:** `bcryptjs` (cost factor `12`, unique per-user salt).
- **Separate signing keys:** Distinct HS256 secrets for `JWT_ACCESS_SECRET` (default TTL `15m`) and `JWT_REFRESH_SECRET` (default TTL `7d`), validated against `issuer` (`twiggy-genie-x`), `audience` (`twiggy-genie-x-api`), `typ`, `sub`, `email`, `role`, `jti`, and `exp`.
- **Refresh rotation & reuse detection:** Raw refresh tokens are never stored; SHA-256 digests are persisted in PostgreSQL, rotated on every refresh, and if a revoked token is replayed, **all** active refresh tokens for that user are revoked and audited (`AUTH_REFRESH_REUSE_DETECTED`).
- **Immediate revocation on deactivation:** `requireAuth` checks live `user.isActive` in PostgreSQL on every request, so deleted/anonymized accounts are rejected immediately with `401`.
- **Role-based access control:** Public registration always assigns `CUSTOMER`. Operational endpoints (`/metrics`, `/api/v1/admin/*`) enforce `requireRole('ADMIN')`.
- **Evaluator token endpoint (`POST /api/eval/token`):**
  - Strictly validated with Zod (`veg | jain | eggetarian | nonveg`, catalog-verified `allergens`, validated `city`, positive integer `budget`, `.strict()` rejects extra fields such as `role`).
  - Pre-validates diet (`eggetarian → egg`) and allergen codes before inserting any DB row.
  - Provisions a fresh isolated `CUSTOMER` account (`eval+<uuid>@eval.twiggy.local`, high-entropy random password never returned, allergies stored as `SEVERE`), records `EVAL_TOKEN_ISSUED` in `audit_logs`, and **never mints, sets, or returns refresh tokens**.
  - Protected by its own dedicated rate limiter (`eval_token`, `30 / 60s` per IP) and returns exact contract `{ "token": "<access-token>" }`.

---

## 5. Remote MCP Streamable HTTP Flow (`/mcp`)

```mermaid
sequenceDiagram
  participant C as MCP Client
  participant R as Express /mcp Router
  participant A as requireAuth (JWT + isActive)
  participant S as McpServer (13 tools)
  participant B as Backend Commerce Services

  C->>R: POST /mcp (initialize, Bearer JWT)
  R->>A: Verify HS256 JWT + DB isActive
  A-->>R: req.auth { userId, role }
  R->>S: Create per-session McpServer bound to userId
  R-->>C: 200 OK + mcp-session-id header
  C->>R: POST /mcp (tools/call, Bearer JWT, mcp-session-id)
  R->>R: Assert session.userId === req.auth.userId (else 403)
  R->>S: Dispatch typed Zod-validated tool
  S->>B: Call shared service with session userId (no userId arg accepted)
  B-->>S: Authoritative DB result
  S-->>C: JSON / SSE ToolResult + untrustedDataNotice (catalog tools)
  C->>R: DELETE /mcp (mcp-session-id)
  R-->>C: 200 OK (session removed; subsequent calls return 404)
```

All **8 mandatory tools** (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`) and **5 extended tools** (`clear_cart`, `update_cart_item`, `get_profile`, `get_order_history`, `get_recommendations`) delegate directly to existing backend services with zero duplicated business logic.

---

## 6. MCP Session Isolation

- Every session is created only after `requireAuth` succeeds and stored in `Map<sessionId, ActiveMcpSession>` keyed by a `crypto.randomUUID()` session ID and bound permanently to `auth.userId`.
- If another authenticated user attempts to reuse or close someone else's `mcp-session-id`, the router immediately logs `mcp_auth_rejected` (`SESSION_USER_MISMATCH`) with an anonymized `usr_<sha256_prefix>` reference and returns **`403 MCP_SESSION_FORBIDDEN`**.
- **Zero client-supplied identity:** No MCP tool schema accepts `userId` or `price`.
- Idle sessions expire automatically after **30 minutes** (`SESSION_TTL_MS`), and graceful shutdown closes all active transports cleanly.

---

## 7. Hybrid AI Genie Agent Flow

```text
User message
  -> Prompt-injection detector (blocks override / bypass / secret-exfil instructions)
  -> Language detector (en / hi / hinglish, persists conversation preference)
  -> Deterministic intent & entity extractor (diet, allergens, budget, ETA, qty, context)
  -> Clarification check (ambiguous utterances like "something nice" / "make it two")
  -> User profile lookup (dietary preferences, allergies, city, budget)
  -> Shared MCP tool adapter (never invokes place_order on a single turn)
  -> Output grounding validator (prevents false order claims & scrubs secret patterns)
  -> Optional Gemini polish (fact-summary only; never overrides prices/order state)
  -> SSE stream (meta / intent / tool_start / tool_end / delta / error / done)
```

- **Local privacy boundary:** `ANALYTICS_QUERY` turns execute locally against persisted PostgreSQL records and **never** transmit personal spending/order analytics to Gemini.
- **Resilient fallback:** When `AI_PROVIDER=none` or Gemini fails/times out, the engine returns grounded deterministic responses cleanly without crashing or dropping safety rules.

---

## 8. Confirmation ID Security Model

Every order placement passes through `CheckoutOrderService` with server-authoritative integer-paise pricing (`rupeesToPaise`):

1. **`preview_order` / `POST /api/v1/checkout/preview`:** Re-validates active cart, restaurant operating hours (`Asia/Kolkata`, including overnight schedules), dish availability, address ownership, coupon eligibility, and dietary/allergen warnings. Emits a cryptographically random `confirmationId` (`cfm_*`) valid for **10 minutes** (`CONFIRMATION_TTL_MS = 600_000`) with SHA-256 fingerprints bound to the cart, delivery address, and safety profile.
2. **Invalidation on mutation:** Modifying the cart, address, or preferences marks pending confirmations `REJECTED` (`CONFIRMATION_INVALIDATED`).
3. **High-value secondary confirmation (`> ₹2,000`):** Orders exceeding `200_000` paise set `requiresHighValueConfirmation: true` and require either `POST /api/v1/checkout/confirm` or explicit `highValueConfirmed: true` alongside `explicitConfirm: true`.
4. **Atomic single-use claim:** `place_order` executes `tx.checkoutConfirmation.updateMany({ where: { status: 'PENDING', usedAt: null, expiresAt: { gt: now } }, data: { status: 'CONFIRMED', usedAt: now } })`. Expired previews return `410 CONFIRMATION_EXPIRED`; reused previews return `409 CONFIRMATION_ALREADY_USED`.
5. **Idempotency:** Supplying an `idempotencyKey` replays the original order safely instead of creating duplicate orders (scoped strictly to the owning `userId`).

---

## 9. Allergy and Dietary Guardrails

- **Hard catalog filtering:** Restaurant search, menu queries (`get_menu`), personalized recommendations (`get_recommendations`), group-order cross-participant checks, and AI Genie discovery filter strictly against normalized dietary (`veg`, `vegan`, `jain`, `egg`, `nonveg`) and allergen (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`) records before ranking or responding.
- **Evaluation strictness:** `POST /api/eval/token` saves every declared allergen with `severity: 'SEVERE'`.
- **Checkout warnings:** `evaluateSafetyWarnings` surfaces structured `ALLERGEN_CONFLICT` and `DIETARY_MISMATCH` warnings inside checkout preview so users see explicit catalog conflicts before confirming.
- **Untrusted catalog defense:** `sanitizeCatalogText` strips control characters and attaches `UNTRUSTED_DATA_NOTICE` on catalog-returning MCP tools (`search_restaurants`, `get_menu`, `get_recommendations`) so embedded prompt injections are neutralized.
- **Honest disclaimer:** Catalog allergen metadata is record-based and **not** a lab-certified allergen-free guarantee.

---

## 10. Order Lifecycle & Tracking

```text
PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
   \         \
    \---------> CANCELLED (customer-permitted from PLACED / ACCEPTED only)
```

- Order status transitions are enforced server-side (`canTransitionOrderStatus` / `canCustomerCancelOrder`) and logged into `order_status_history`, `audit_logs`, and in-app `notifications`.
- Delivery tracking (`track_order`, `/orders/:orderId`) uses Haversine distance and clearly flagged simulated progress (`isSimulatedProgress: true`, rounded destination coordinates `~550 m`).
- Payments are stubbed (`COD` / `ONLINE_PLACEHOLDER`); no real card/UPI funds are captured.

---

## 11. Evaluation Architecture

| Layer                            | Script / Suite                                      | Mode                                                                               | Purpose                                                                                                                                                                                                               |
| -------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Official intent runner           | `pnpm eval:run` (`scripts/run-evaluation.mjs`)      | Simulated local deterministic (`NullAiProvider` + official 120/3,000 JSON catalog) | Evaluates all 40 official intents; measures task success, diet/allergen/budget violations, unauthorized orders, tool calls, real latency, and `$0` AI cost; outputs JSON + Markdown reports under `docs/evaluations/` |
| Live MCP contract evaluator      | `pnpm eval:mcp:live` (`scripts/mcp-live-eval.mjs`)  | Live HTTP against deployed `/mcp` (non-destructive)                                | Tests auth rejection, hijack `403`, 13 tools, diet/allergen filtering, forged-price ignoring, cart isolation, expiring preview, `explicitConfirm: false` refusal, and cleanup without placing real orders             |
| Isolated MCP contract invariants | `tests/evaluations/mcp-contract-invariants.test.ts` | Local mock HTTP transport                                                          | Tests all 8 mandatory tools and every security invariant including expiry, replay, closed restaurant, high-value confirmation, `track_order`, and `cancel_order`                                                      |
| Unit / Security / Evals          | `tests/unit`, `tests/security`, `tests/evaluations` | Local Vitest                                                                       | Regression suites covering `POST /api/eval/token`, multilingual 72-case eval, recommendation 51-case safety matrix, context eval, observability, and security utilities                                               |
| Live DB integration              | `tests/integration/*-live.test.ts`                  | Isolated disposable rows on Supabase                                               | End-to-end persistence verification (cleaned up in `afterAll`)                                                                                                                                                        |

---

## 12. Deployment Architecture

| Component         | Platform                                             | Manifest                   | Key Operational Notes                                                                                                                                                            |
| ----------------- | ---------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend SPA      | Vercel (`https://twiggy-genie-liart-eta.vercel.app`) | [vercel.json](vercel.json) | `pnpm build:packages && pnpm build:web` → `apps/web/dist`; SPA fallback rewrite `/(.*) -> /index.html`                                                                           |
| Backend API + MCP | Render (`https://twiggy-genie-mb3w.onrender.com`)    | [render.yaml](render.yaml) | Node `22.18.0`; builds `@twiggy/database`, packages, and `@twiggy/api`; health check `/health/ready`; **single instance** (in-memory MCP sessions, caches, rate limits, metrics) |
| Database          | Supabase PostgreSQL                                  | `database/prisma/`         | Pooler `DATABASE_URL` + direct `DIRECT_URL`; 7 migrations applied; `120` restaurants / `3,000` dishes / `840` hours preserved                                                    |

**Environment variable names only (never commit values):** `NODE_ENV`, `NODE_VERSION`, `PORT`, `API_HOST`, `LOG_LEVEL`, `CORS_ORIGIN`, `COOKIE_SAME_SITE`, `DATABASE_URL`, `DIRECT_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `AI_PROVIDER`, `AI_MODEL`, `GEMINI_API_KEY`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `WEATHER_PROVIDER`, `SLOW_REQUEST_THRESHOLD_MS`, `SHUTDOWN_TIMEOUT_MS`, and frontend `VITE_API_BASE_URL`.
