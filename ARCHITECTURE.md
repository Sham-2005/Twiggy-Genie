# Twiggy Genie X — System Architecture

> Complete architectural reference for **Twiggy Genie X** aligned with the real implementation in `apps/web`, `apps/api`, `packages/*`, and `database/prisma/schema.prisma`.

---

## A. High-Level System Architecture

```mermaid
flowchart LR
  User["User Browser\nReact 19 + Vite 6\n(twiggy-genie-liart-eta.vercel.app)"]
  Evaluator["Evaluator / MCP Client\n(Streamable HTTP)"]
  Api["Express 5 API Server\n(twiggy-genie-mb3w.onrender.com)"]
  EvalToken["POST /api/eval/token\n(Isolated CUSTOMER provisioning)"]
  McpRouter["Remote MCP Router\n/mcp (13 typed tools)"]
  Genie["Hybrid AI Genie\n(@twiggy/ai-engine)"]
  Rec["Recommendation Engine\n(@twiggy/recommendation-engine)"]
  Services["Shared Backend Services\n(Auth, User, Commerce, Cart,\nCheckoutOrder, Group, Analytics)"]
  Db["Supabase PostgreSQL\n(Prisma 6 ORM)"]
  Gemini["Google Gemini API\n(optional, server-only)"]
  Meteo["Open-Meteo Weather\n(optional, key-less)"]

  User -->|"HTTPS JSON / SSE + Bearer JWT\n+ HttpOnly Refresh Cookie"| Api
  Evaluator -->|"POST /api/eval/token"| EvalToken
  EvalToken -->|"HS256 Access JWT"| Evaluator
  Evaluator -->|"Bearer JWT + mcp-session-id"| McpRouter
  Api --> McpRouter
  Api --> Genie
  Api --> Rec
  Api --> Services
  McpRouter -->|"createMcpServiceAdapter"| Services
  Genie -->|"Shared Tool Adapter"| Services
  Genie -.->|"Fact-grounded polish only"| Gemini
  Rec -.->|"0.1° rounded coords, 30m TTL"| Meteo
  Services -->|"Parameterized Prisma queries"| Db
```

All commerce, safety, pricing, and isolation rules live once inside `apps/api/src/services/`. REST routes (`/api/v1/*`), Remote MCP (`/mcp`), the AI Genie (`@twiggy/ai-engine`), and `POST /api/eval/token` reuse those exact services without duplicating business logic.

---

## B. Database ER Diagram (Normalized Prisma Schema)

Mirrors `database/prisma/schema.prisma` (migrations `0001_init` through `0007_group_orders`):

```mermaid
erDiagram
  User ||--o| UserProfile : has
  User ||--o{ Address : owns
  User ||--o{ RefreshToken : holds
  User ||--o{ Cart : owns
  User ||--o{ Order : places
  User ||--o{ Conversation : starts
  User ||--o{ Notification : receives
  User ||--o{ AuditLog : triggers
  User ||--o{ FavoriteDish : saves
  User ||--o{ FavoriteRestaurant : saves
  User ||--o{ GroupOrder : hosts
  User ||--o{ GroupOrderMember : joins
  User ||--o{ GroupOrderItem : adds
  User ||--o{ CheckoutConfirmation : owns
  User ||--o{ CouponRedemption : redeems

  UserProfile ||--o{ UserDietaryPreference : declares
  DietaryPreference ||--o{ UserDietaryPreference : defines
  UserProfile ||--o{ UserAllergy : declares
  Allergy ||--o{ UserAllergy : defines

  FoodCategory ||--o{ Restaurant : categorizes
  FoodCategory ||--o{ Dish : categorizes
  Restaurant ||--o{ RestaurantHour : schedules
  Restaurant ||--o{ Dish : serves
  Dish ||--o{ DishIngredient : lists
  Dish ||--o{ DishAllergen : contains
  Allergy ||--o{ DishAllergen : tags

  Cart ||--o{ CartItem : contains
  Dish ||--o{ CartItem : references
  Cart ||--o{ CheckoutConfirmation : previews

  Order ||--o{ OrderItem : includes
  Dish ||--o{ OrderItem : snapshots
  Order ||--o{ OrderStatusHistory : tracks
  Order ||--o| OrderConfirmation : confirms
  Order ||--o| CheckoutConfirmation : redeemed_by
  Order ||--o| Payment : records
  Order ||--o| CouponRedemption : applies
  Coupon ||--o{ CouponRedemption : tracks

  Conversation ||--o{ Message : contains
  GroupOrder ||--o{ GroupOrderMember : enrolls
  GroupOrder ||--o{ GroupOrderItem : aggregates
  GroupOrder }o--|| Restaurant : targets
  GroupOrder }o--o| Order : converts_to
```

Official dataset integrity: `restaurants` (`R001`–`R120`), `dishes` (`D0001`–`D3000`), and `restaurant_hours` (`840` rows, 7 days × 120 restaurants) preserve original identifiers verbatim.

---

## C. Authentication and Authorization Flow

```mermaid
sequenceDiagram
  participant Client as Browser / API Client
  participant Auth as /api/v1/auth & /api/eval
  participant Mw as requireAuth & requireRole
  participant DB as Supabase PostgreSQL

  Client->>Auth: POST /api/v1/auth/register or /login
  Auth->>DB: Verify bcryptjs (cost 12) / create CUSTOMER
  Auth->>DB: Persist SHA-256 refresh token digest
  Auth-->>Client: Access JWT (15m, memory) + HttpOnly Secure SameSite=None Cookie

  Note over Client,Auth: Evaluator isolation path (zero refresh token minted)
  Client->>Auth: POST /api/eval/token { diet, allergens, city, budget }
  Auth->>DB: Pre-validate catalog codes, create eval+<uuid>@eval.twiggy.local (CUSTOMER)
  Auth-->>Client: 200 OK { "token": "<HS256 access JWT>" }

  Client->>Mw: Protected Request (Authorization: Bearer <access JWT>)
  Mw->>Mw: Verify HS256, issuer, audience, typ="access", exp, role
  Mw->>DB: Check live user.isActive (immediate block after deletion)
  Mw-->>Client: 401 if missing/invalid/deactivated; 403 if role != ADMIN on admin routes

  Client->>Auth: POST /api/v1/auth/refresh
  Auth->>DB: Lookup SHA-256 hash; if already revoked -> revoke ALL user sessions + audit
  Auth->>DB: Rotate refresh token and issue new access JWT
  Auth-->>Client: 200 OK (rotated tokens)
```

- Access tokens (`JWT_ACCESS_SECRET`) and refresh tokens (`JWT_REFRESH_SECRET`) use **distinct** HS256 signing secrets.
- Public registration and `POST /api/eval/token` strictly assign `CUSTOMER` and reject extra fields such as `role` with `400`.
- Account deletion (`POST /api/v1/auth/delete-account`) anonymizes and sets `isActive=false`, revoking all refresh tokens and blocking unexpired access tokens immediately on the next `requireAuth` check.

---

## D. MCP Request Lifecycle (`/mcp` — Streamable HTTP)

```mermaid
sequenceDiagram
  participant C as MCP Client / Inspector
  participant L as mcpLimiter (120/60s)
  participant A as requireAuth (JWT + isActive)
  participant R as /mcp Router
  participant S as Per-User McpServer
  participant B as Backend Commerce Services

  C->>L: POST /mcp (initialize, Bearer JWT)
  L->>A: Rate limit OK
  A-->>R: req.auth { userId, role }
  R->>S: Create session UUID + McpServer bound to auth.userId
  R-->>C: 200 OK + mcp-session-id header (exposed via CORS)

  C->>R: POST /mcp (tools/call, Bearer JWT, mcp-session-id)
  R->>R: Assert session exists (else 404) & session.userId === auth.userId (else 403)
  R->>S: Validate tool args via Zod (no userId or price params accepted)
  S->>B: Execute service scoped strictly to session userId
  B-->>S: Authoritative DB DTO
  S-->>C: ToolResult + structuredContent (+ untrustedDataNotice on catalog tools)

  C->>R: DELETE /mcp (mcp-session-id)
  R-->>C: 200 OK (transport closed; session evicted; subsequent call returns HTTP 404)
```

- Idle sessions expire after **30 minutes** (`SESSION_TTL_MS`).
- Logs record anonymized `usr_<sha256_prefix>` references, never raw emails, JWTs, or DB URLs.

---

## E. Genie Agent Decision Workflow

```mermaid
flowchart TD
  Msg["User Message (EN / HI / Hinglish / Voice STT)"] --> Inj["Prompt-Injection Guard\n(blocks override / bypass / secret leaks)"]
  Inj -->|Blocked| Refuse["Localized Refusal\n(toolCalls = [])"]
  Inj -->|Safe| Lang["Language Detector\n(en / hi / hinglish + session persistence)"]
  Lang --> Nlu["Deterministic Intent & Entity Extractor\n(diet, allergens, budget, ETA, qty, context)"]
  Nlu -->|Ambiguous| Clarify["Clarifying Question\n(requiresClarification = true)"]
  Nlu -->|ANALYTICS_QUERY| LocalAnalytics["Local PostgreSQL Analytics\n(NEVER sent to external LLM)"]
  Nlu -->|Food / Cart / Order Intent| Profile["Load User Profile\n(dietary codes + SEVERE/MOD/MILD allergies)"]
  Profile --> AllergyGuard["Allergy Conflict Check\n(e.g. prawn + shellfish -> refuse/alt)"]
  AllergyGuard --> McpExec["Execute Shared MCP Tool Adapter\n(never calls place_order in single turn)"]
  McpExec --> Ground["Output Grounding Validator\n(blocks false order claims & secret leaks)"]
  Ground --> LlmOpt{"AI_PROVIDER=gemini\n& factSummaryForLlm?"}
  LlmOpt -->|Yes| Gemini["Gemini Fact-Summary Polish\n(12s timeout, max 2 retries)"]
  Gemini -->|Success| Sse["Emit SSE Stream\n(meta, intent, tool_start/end, delta, done)"]
  Gemini -->|Error / Timeout| Fallback["Deterministic Grounded Reply\n(fallbackUsed = true)"]
  LlmOpt -->|No| Sse
  Fallback --> Sse
```

---

## F. Secure Checkout and Confirmation Flow

```mermaid
sequenceDiagram
  participant U as User / MCP Client
  participant API as Cart & CheckoutOrderService
  participant DB as Supabase PostgreSQL

  U->>API: add_to_cart (dishId, qty) — client price ignored
  API->>DB: Verify restaurant open (Asia/Kolkata) & dish available; read DB price
  API-->>U: CartDto (exact integer paise)

  U->>API: preview_order / POST /checkout/preview (addressId, couponCode?)
  API->>DB: Verify address ownership, hours, coupon, dietary/allergen warnings
  API->>DB: Compute SHA-256 fingerprints (cart + address + safety profile)
  API->>DB: Persist CheckoutConfirmation (cfm_*, PENDING, TTL = 10 min)
  API-->>U: CheckoutPreviewDto (totalPaise, requiresHighValueConfirmation, safetyWarnings)

  opt totalPaise > 200,000 (₹2,000)
    U->>API: POST /checkout/confirm (confirmationId)
    API->>DB: Mark highValueConfirmed = true
  end

  U->>API: place_order / POST /orders (confirmationId, explicitConfirm: true, idempotencyKey?)
  API->>API: Reject if explicitConfirm !== true (400) or high-value unconfirmed (400)
  API->>DB: Check idempotencyKey replay (same user -> return original order)
  API->>DB: Atomic updateMany WHERE status=PENDING AND usedAt IS NULL AND expiresAt > now
  Note over API,DB: Expired -> 410 CONFIRMATION_EXPIRED | Reused -> 409 CONFIRMATION_ALREADY_USED
  API->>DB: Re-verify restaurant open + create Order, OrderItem snapshots, Payment, StatusHistory
  API-->>U: 201 Created OrderDto (or 200 idempotent replay)
```

---

## G. Order Lifecycle

```mermaid
stateDiagram-v2
  [*] --> PLACED : explicitConfirm + atomic claim
  PLACED --> ACCEPTED : Admin / restaurant transition
  ACCEPTED --> PREPARING : Admin / restaurant transition
  PREPARING --> OUT_FOR_DELIVERY : Admin / restaurant transition
  OUT_FOR_DELIVERY --> DELIVERED : Final delivery
  PLACED --> CANCELLED : Customer cancel (reason required)
  ACCEPTED --> CANCELLED : Customer cancel (reason required)
  DELIVERED --> [*]
  CANCELLED --> [*]
```

Every transition logs `OrderStatusHistory`, `AuditLog`, and an idempotent in-app `Notification` (deduped via `dedupeKey`). Customer cancellation is rejected once preparation starts (`PREPARING` or later).

---

## H. Group-Order Workflow

```mermaid
flowchart LR
  Host["Organizer (User A)"] --> Create["POST /api/v1/groups\n(restaurantId, title, maxParticipants, expiry)"]
  Create --> Code["Unique Invite Code\n(status = OPEN)"]
  Member["Participant (User B)"] --> Join["POST /api/v1/groups/join\n(validates auth, expiry, duplicate 409, status)"]
  Host --> ItemsA["Add / Update Shared Items\n(server DB pricing)"]
  Member --> ItemsB["Add / Update Shared Items\n(cross-participant allergy check)"]
  ItemsA --> Preview["Organizer-only\nPOST /groups/:id/checkout/preview\n(non-organizer -> 403 ORGANIZER_ONLY)"]
  ItemsB --> Preview
  Preview --> Hv["If > ₹2,000:\nPOST /groups/:id/checkout/confirm"]
  Hv --> Place["Organizer-only\nPOST /groups/:id/checkout/place\n(explicitConfirm + idempotencyKey)"]
  Place --> Order["Single Group Order\n(status = ORDERED)"]
  Create -.-> Cancel["Organizer cancels\nPATCH /groups/:id/status { CANCELLED }"]
```

Non-members attempting `GET /api/v1/groups/:groupId` receive `404`. Participants cannot preview or place the group order (`403 ORGANIZER_ONLY`).

---

## I. Hybrid & Context-Aware Recommendation Engine

```mermaid
flowchart TD
  Req["Recommendation Request (userId, optional city/budget/mealSlot/weather)"] --> Prof["Load User Profile + History + Favorites"]
  Prof --> HardFilter["HARD SAFETY FILTERS (before scoring)\n1. Exclude closed restaurants\n2. Exclude unavailable dishes\n3. Enforce dietary classification (veg/vegan/jain/egg)\n4. Exclude ALL catalog allergens in profile\n5. Enforce maxBudget when specified"]
  HardFilter --> Context["Context Enrichment\n• Meal slot (IST hour)\n• Indian season\n• Optional Open-Meteo weather (0.1° rounded coords, 30m cache)"]
  Context --> Score["Weighted Hybrid Scorer\n(preference match + cuisine + rating + ETA/distance\n+ price fit + recency decay + context bonus)"]
  Score --> Conf["Deterministic Confidence\n(LOW / MEDIUM / HIGH) + Human-Readable Explanations"]
  Conf --> Out["Ranked Safe Dishes + Allergen Disclaimer"]
```

Hard safety constraints always execute **before** scoring; no popularity, weather, or personalization score can promote an allergen-conflicting or diet-violating dish.

---

## J. Production Deployment Architecture

```mermaid
flowchart TB
  Internet["Public Users & Evaluators (HTTPS)"]
  Vercel["Vercel Edge / Static SPA\nhttps://twiggy-genie-liart-eta.vercel.app\n(vercel.json, apps/web/dist)"]
  Render["Render Web Service (Node 22.18.0, 1 instance)\nhttps://twiggy-genie-mb3w.onrender.com\n(render.yaml, trust proxy = 1)"]
  Supa["Supabase PostgreSQL\nTransaction Pooler (:6543) + Direct (:5432)\n(7 Prisma migrations, 120R / 3000D / 840H)"]
  Ext["External Optional APIs\n• Google Gemini REST\n• Open-Meteo Weather"]

  Internet --> Vercel
  Internet -->|"REST /api/v1/*, /api/eval/token, /mcp"| Render
  Vercel -->|"VITE_API_BASE_URL + CORS_ORIGIN + SameSite=None Cookie"| Render
  Render --> Supa
  Render -.-> Ext
```

---

## Architectural Rationale & Trade-Offs

### Why Hybrid Deterministic + LLM Architecture?

Pure LLM routing is non-deterministic, vulnerable to prompt injection, slow, and expensive. Twiggy Genie X uses deterministic TypeScript logic (`packages/ai-engine`) for safety-critical routing, intent/entity extraction, cart/order state transitions, language detection, and local analytics, invoking Gemini **only** to polish non-transactional verified fact summaries. When Gemini is disabled or unavailable, the app remains functional with `NullAiProvider` / deterministic fallback.

### Why Backend Guardrails Are Separate from Prompts

System prompts are probabilistic suggestions; attackers can inject instructions via user messages or restaurant descriptions. Enforcing authentication, `userId` scoping, Zod schemas, catalog allergen/diet filters, integer-paise pricing, confirmation expiry, and high-value consent inside TypeScript + PostgreSQL ensures **even a fully compromised prompt cannot bypass backend security**.

### Why Prices Are Server-Authoritative

Cart items and MCP tool inputs never trust client-submitted prices or totals. Every subtotal, coupon discount, tax (`5%` default bps), delivery charge, and total is recomputed from authoritative PostgreSQL dish prices using integer paise (`rupeesToPaise`) to eliminate floating-point drift and tampering.

### Why Confirmation IDs Are Required

Single-turn chat commands and buggy client retries must never accidentally place orders. Requiring a server-issued `cfm_*` preview bound by SHA-256 fingerprints (`cart + address + safety profile`), a 10-minute TTL, atomic single-use claiming, `explicitConfirm: true`, and secondary consent above `₹2,000` guarantees explicit user intent and blocks replay attacks.

### How Per-User MCP Isolation Works

Every `/mcp` session requires a valid Bearer JWT verified against live `user.isActive`, creates its own `McpServer` bound permanently to `auth.userId`, rejects cross-user `mcp-session-id` access with `403`, and exposes zero `userId` tool parameters.

### How JWT and Refresh Tokens Work

Short-lived HS256 access tokens stay in memory (never `localStorage`). Refresh tokens stay in `HttpOnly; Secure; SameSite=None` cookies, hashed with SHA-256 in PostgreSQL, rotated on use, and trigger full-account session revocation if a revoked token is replayed.

### How Allergens and Diet Restrictions Are Enforced

Catalog filtering runs deterministically before ranking in discovery, menus, recommendations, and Genie queries, while `POST /api/eval/token` saves declared allergens as `SEVERE`. Checkout preview surfaces `ALLERGEN_CONFLICT` and `DIETARY_MISMATCH` warnings (`evaluateSafetyWarnings`) so conflicts are visible prior to confirmation.

### How SSE Streaming Works

`POST /api/v1/genie/chat/stream` streams structured Server-Sent Events (`meta`, `intent`, `tool_start`, `tool_end`, `delta`, `error`, `done`) so clients show real-time tool progress and incremental responses without exposing raw backend exceptions.

### How Weather and Contextual Recommendations Work

`OpenMeteoWeatherProvider` calls the key-less Open-Meteo endpoint using coordinates rounded to `0.1°` (~11 km, protecting exact user location) with a 30-minute TTL cache. Combined with IST meal slots and Indian seasons, it adds bounded contextual bonuses only after hard safety filters pass.

### Which Components Are Simulated

- **Payments:** Stubbed (`COD` / `ONLINE_PLACEHOLDER`); no real money/card/UPI processing.
- **Delivery Tracking & ETA:** Haversine distance approximation and simulated progress (`isSimulatedProgress: true`, destination rounded `~550 m`).
- **Offline Evaluations:** `pnpm eval:run` runs `GenieAgent` with `NullAiProvider` against the official local JSON catalog stub (no external API calls).
- **Allergen Labels:** Based on catalog records, **not** lab-certified allergen-free guarantees.

### Current Scaling Limitations & Trade-Offs

- **Single-instance in-memory state:** MCP sessions (`30m` TTL), `express-rate-limit` counters, `ApiMetricsRegistry`, recommendation/analytics TTL caches, and weather cache live in process memory. Horizontal scaling beyond 1 Render instance requires Redis/shared state.
- **Cross-site cookies:** Separate `*.vercel.app` and `*.onrender.com` domains rely on `SameSite=None; Secure`; strict third-party-cookie-blocking browsers may prefer custom subdomains sharing a root domain.
- **Supabase connection pooling:** Session-mode pooling (`:5432`) caps concurrent clients at `15`; production `DATABASE_URL` should use Supabase's transaction pooler (`:6543`, `?pgbouncer=true&sslmode=require`) with `DIRECT_URL` on `:5432` for migrations.
- **Gemini live latency:** Phase 11.2 observed `fallbackUsed=true` (`29.9s–41.8s`) on live Render Gemini-polished turns; inspect Render logs for `GEMINI_API_KEY` / `AI_MODEL` status or set `AI_PROVIDER=none`.
