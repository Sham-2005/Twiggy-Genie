# API Reference — Twiggy Genie X

## 1. Base URL & Versioning

- **Local default:** `http://localhost:4000/api/v1`
- **Prefix constant:** `API_BASE_PATH` (`/api/v1`) exported by `@twiggy/shared`
- **Vite dev proxy:** Requests to `/api/*` on `http://localhost:5173` proxy to `http://localhost:4000`

## 2. Response Envelope

All endpoints return a consistent JSON envelope defined by `ApiResponse<T>` in `@twiggy/shared`:

```json
{
  "success": true,
  "data": {},
  "timestamp": "2026-12-25T15:00:00.000Z"
}
```

Error responses use the same envelope with `success: false`:

```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "The requested resource was not found."
  },
  "timestamp": "2026-12-25T15:00:00.000Z"
}
```

## 3. Health Endpoint

- `GET /api/v1/health` — Public liveness check (`200 OK`)

## 4. Authentication Endpoints (`/api/v1/auth`)

Auth and database routes mount automatically when `DATABASE_URL`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET` are configured in `.env`.

| Method | Path                    | Auth                           | Description                                                                                                                                                       |
| ------ | ----------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/auth/register` | Public                         | Registers a new `CUSTOMER` account (rejects `role` field to prevent escalation), creates profile, issues access + refresh tokens, sets `HttpOnly` refresh cookie. |
| `POST` | `/api/v1/auth/login`    | Public                         | Verifies email + password with constant-time `scrypt`, issues access + refresh tokens, records login timestamp and audit log.                                     |
| `POST` | `/api/v1/auth/refresh`  | Refresh token (body or cookie) | Validates refresh JWT & SHA-256 hash in PostgreSQL, rotates token, and revokes all user sessions on reuse detection.                                              |
| `POST` | `/api/v1/auth/logout`   | Optional refresh token         | Revokes refresh token server-side and clears refresh cookie.                                                                                                      |
| `GET`  | `/api/v1/auth/me`       | Bearer access token            | Returns sanitized current user summary (never `passwordHash`).                                                                                                    |

## 5. User Profile, Preferences & Addresses (`/api/v1/users/me`)

All endpoints require a valid Bearer access token and are strictly scoped to the authenticated user's `userId`. Accessing another user's address ID returns `404 NOT_FOUND`.

| Method   | Path                                    | Description                                                                                                                                                       |
| -------- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/users/me/profile`              | Returns profile, dietary preferences, allergies, cuisine/spice/budget preferences, and addresses.                                                                 |
| `PATCH`  | `/api/v1/users/me/profile`              | Updates `fullName`, `phone`, `preferredCity`, `cuisinePreferences`, `spicePreference` (0–5), `budgetMin`/`budgetMax`, `defaultAddressId` (must belong to caller). |
| `PUT`    | `/api/v1/users/me/dietary-preferences`  | Replaces dietary preferences using canonical codes (`{ "codes": ["veg", "jain"] }`).                                                                              |
| `PUT`    | `/api/v1/users/me/allergies`            | Replaces allergies with severity (`{ "items": [{ "code": "peanut", "severity": "SEVERE" }] }`).                                                                   |
| `GET`    | `/api/v1/users/me/addresses`            | Lists caller's saved delivery addresses.                                                                                                                          |
| `POST`   | `/api/v1/users/me/addresses`            | Creates a delivery address; atomically switches default if `isDefault: true`.                                                                                     |
| `GET`    | `/api/v1/users/me/addresses/:addressId` | Reads a single address owned by caller (`404` otherwise).                                                                                                         |
| `PATCH`  | `/api/v1/users/me/addresses/:addressId` | Updates an address owned by caller (`404` otherwise).                                                                                                             |
| `DELETE` | `/api/v1/users/me/addresses/:addressId` | Deletes an address owned by caller (`404` otherwise).                                                                                                             |

## 6. Preference Reference Options

- `GET /api/v1/preferences/options` — Lists canonical `dietaryPreferences` and `allergies`.

## 7. Admin Endpoints (RBAC)

All `/api/v1/admin/*` endpoints require a valid Bearer access token with role `ADMIN` (`401` unauthenticated, `403` non-admin). Every mutation records an entry in `audit_logs`.

- `GET /api/v1/admin/audit-logs?limit=50` — Recent sanitized audit logs (`limit` capped at `100`).
- `POST /api/v1/admin/restaurants` — Create restaurant (optionally with 7-day `hours`).
- `PATCH /api/v1/admin/restaurants/:restaurantId` — Update restaurant fields.
- `PATCH /api/v1/admin/restaurants/:restaurantId/availability` — Update `isOpen` and/or operating hours.
- `POST /api/v1/admin/dishes` — Create dish with optional `description`, `imageUrl`, `allergenCodes`, and `ingredients`.
- `PATCH /api/v1/admin/dishes/:dishId` — Update dish details.
- `PATCH /api/v1/admin/dishes/:dishId/price` — Update dish price (`{ "price": 249 }`).
- `PATCH /api/v1/admin/dishes/:dishId/availability` — Update dish availability (`{ "isAvailable": false }`).
- `POST /api/v1/admin/categories` — Create food category.
- `PATCH /api/v1/admin/categories/:categoryId` — Update food category.
- `DELETE /api/v1/admin/categories/:categoryId` — Delete food category.

## 8. Food Commerce Endpoints (Phase 3)

All list endpoints support `page` (default `1`), `limit` (default `20`, max `100`), and return `{ items, pagination }`.

### Restaurants

| Method | Path                                             | Key Query Params                                                                                                                                                                                                                                                               |
| ------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`  | `/api/v1/restaurants`                            | `q`, `city`, `cuisine`, `minRating`, `priceBand`, `minPriceBand`, `maxPriceBand`, `availableOnly`, `maxDeliveryMinutes`, `vegOnly`, `jainOnly`, `lat` + `lng`, `maxDistanceKm`, `sortBy` (`rating`/`name`/`priceBand`/`distance`), `sortOrder` (`asc`/`desc`), `page`, `limit` |
| `GET`  | `/api/v1/restaurants/nearby`                     | Required `lat`, `lng`; optional `maxDistanceKm`, `city`, `cuisine`, `availableOnly`, etc. Ranked by Haversine distance                                                                                                                                                         |
| `GET`  | `/api/v1/restaurants/:restaurantId`              | Optional `lat` + `lng` for distance/ETA estimate. Includes 7-day `hours`, `availability`, and `dishCount`                                                                                                                                                                      |
| `GET`  | `/api/v1/restaurants/:restaurantId/menu`         | Same dish filter params as `GET /api/v1/dishes`                                                                                                                                                                                                                                |
| `GET`  | `/api/v1/restaurants/:restaurantId/availability` | Evaluates `isOpen` flag + operating hours in `Asia/Kolkata`, including overnight shifts (`18:00-02:00`)                                                                                                                                                                        |

### Dishes & Categories

| Method | Path                                  | Key Query Params                                                                                                                                                                                                                                                                                                               |
| ------ | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`  | `/api/v1/dishes`                      | `q`, `restaurantId`, `city`, `cuisine`, `category`, `minPrice`, `maxPrice`, `minRating`, `vegType` (`VEG`/`EGG`/`NONVEG`), `jainFriendly`, `minSpiceLevel`, `maxSpiceLevel`, `excludeAllergens` (CSV, e.g. `peanut,tree_nut`), `availableOnly`, `sortBy` (`price`/`rating`/`prepMinutes`/`name`), `sortOrder`, `page`, `limit` |
| `GET`  | `/api/v1/dishes/:dishId`              | Returns dish details, ingredients, allergens, `isOrderable`, and `allergenDisclaimer`                                                                                                                                                                                                                                          |
| `GET`  | `/api/v1/dishes/:dishId/availability` | Checks both dish `isAvailable` and parent restaurant availability                                                                                                                                                                                                                                                              |
| `GET`  | `/api/v1/categories`                  | Lists food categories with restaurant and dish counts                                                                                                                                                                                                                                                                          |

### Unified Search

- `GET /api/v1/search?q=...` — Deterministic natural-language parser + Prisma query returning `{ appliedFilters, restaurants, dishes }`. Supports queries such as:
  - `"Find vegetarian restaurants in Chennai."`
  - `"Show South Indian food under ₹250."`
  - `"Find paneer dishes without nuts."`
  - `"Find restaurants with ratings above 4."`
  - `"Show available Jain food."`
- Explicit query parameters (`city`, `cuisine`, `vegType`, `jainFriendly`, `minRating`, `minPrice`, `maxPrice`, `excludeAllergens`, `availableOnly`, `lat`, `lng`) override parsed hints.

### Delivery ETA Approximation

ETA is calculated as `prepMinutes + max(5, ceil((distanceKm / 22) * 60) + 5)` using great-circle Haversine distance (`method: "haversine-approximation"`). It does **not** reflect live traffic or GPS tracking.

### Allergen Safety Disclaimer

All dish responses include `allergenDataSource: "catalog-record"` and a disclaimer clarifying that catalog allergen records are not lab-certified allergen-free guarantees.

## 9. Cart, Checkout, Order & Tracking Endpoints (Phase 4)

All cart, checkout, and order endpoints require a valid Bearer access token and isolate data strictly to `req.auth.userId`. All monetary values are calculated on the backend in **integer paise** (`INR`).

### Cart (`/api/v1/cart`)

| Method   | Path                         | Description                                                                                                                                                    |
| -------- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/cart`               | Retrieves authenticated user's active cart with live DB prices & subtotal                                                                                      |
| `POST`   | `/api/v1/cart/items`         | Adds dish (`dishId`, `quantity`, optional `notes`, `replaceCart`). Returns `409 CART_RESTAURANT_CONFLICT` if switching restaurants without `replaceCart: true` |
| `PATCH`  | `/api/v1/cart/items/:itemId` | Updates item quantity (`0` removes item) and invalidates pending confirmations                                                                                 |
| `DELETE` | `/api/v1/cart/items/:itemId` | Removes item from caller's active cart                                                                                                                         |
| `DELETE` | `/api/v1/cart`               | Clears caller's active cart                                                                                                                                    |

### Checkout & Confirmation (`/api/v1/checkout`)

| Method | Path                       | Description                                                                                                                                                                                                          |
| ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/checkout/preview` | Validates cart, dishes, restaurant hours, address ownership, dietary/allergy warnings & coupon; calculates exact paise pricing; creates single-use `confirmationId` (10-minute expiry) bound by SHA-256 fingerprints |
| `POST` | `/api/v1/checkout/confirm` | Secondary explicit confirmation endpoint required for orders exceeding ₹2,000 (`200,000` paise)                                                                                                                      |

### Orders & Tracking (`/api/v1/orders`)

| Method | Path                             | Description                                                                                                                                                                 |
| ------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST` | `/api/v1/orders`                 | Places order inside a Prisma transaction. Requires `confirmationId` + `explicitConfirm: true` (plus high-value confirmation if > ₹2,000). Supports `Idempotency-Key` header |
| `GET`  | `/api/v1/orders`                 | Paginated order history for authenticated user                                                                                                                              |
| `GET`  | `/api/v1/orders/:orderId`        | Order details with pricing & delivery address snapshots (`404` for foreign orders)                                                                                          |
| `GET`  | `/api/v1/orders/:orderId/track`  | Order status, timeline, ETA, restaurant & items (`isSimulatedProgress: true`, no live GPS)                                                                                  |
| `POST` | `/api/v1/orders/:orderId/cancel` | Cancels caller's order when status is `PLACED` or `ACCEPTED` with required `reason`                                                                                         |

### Admin / Restaurant Order Lifecycle & Coupons

- `PATCH /api/v1/admin/orders/:orderId/status` (`ADMIN` or `RESTAURANT_OWNER`) — Enforces `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (and `CANCELLED` from `PLACED`/`ACCEPTED`)
- `POST /api/v1/admin/coupons` (`ADMIN`) — Creates percentage or fixed-amount coupons with min-order, cap, expiry, global & per-user limits

## 10. Remote MCP Endpoint (Phase 5)

- **Endpoint:** `POST / GET / DELETE /mcp` (Streamable HTTP transport, `@modelcontextprotocol/sdk@1.32.3`)
- **Auth:** Requires `Authorization: Bearer <JWT_ACCESS_TOKEN>` and enforces per-user `mcp-session-id` binding.
- **Tools:** 13 typed tools (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`, `clear_cart`, `update_cart_item`, `get_profile`, `get_order_history`, `get_recommendations`).
- Full specification: [MCP.md](MCP.md).

## 11. Genie AI Conversational Endpoints (Phase 6)

All endpoints require a valid Bearer access token and isolate conversations strictly to `req.auth.userId`.

| Method   | Path                                          | Description                                                                                                                                             |
| -------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST`   | `/api/v1/genie/chat`                          | Executes one conversational turn (`{ message, conversationId? }`), returning reply, intent, entities, toolEvents, pendingAction & observability metrics |
| `POST`   | `/api/v1/genie/chat/stream`                   | Streams SSE events: `meta`, `intent`, `tool_start`, `tool_end`, `delta`, `error`, `done`                                                                |
| `GET`    | `/api/v1/genie/conversations`                 | Lists caller's conversations with message counts                                                                                                        |
| `GET`    | `/api/v1/genie/conversations/:conversationId` | Full message history for caller's conversation (`404` for foreign IDs)                                                                                  |
| `DELETE` | `/api/v1/genie/conversations/:conversationId` | Deletes caller's conversation (`404` for foreign IDs)                                                                                                   |

Full architecture & evaluation docs: [AI_ARCHITECTURE.md](AI_ARCHITECTURE.md), [AI_EVALUATION.md](AI_EVALUATION.md).

## 12. Intelligent Recommendation Endpoints (Phase 7)

All endpoints require a valid Bearer access token and isolate personalization & cache strictly per `req.auth.userId`.

| Method | Path                                  | Description                                                                                                          |
| ------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/api/v1/recommendations`             | Combined ranked dish + restaurant recommendations with score breakdown & explanations                                |
| `GET`  | `/api/v1/recommendations/dishes`      | Ranked dish recommendations filtered by hard dietary/allergen/availability rules                                     |
| `GET`  | `/api/v1/recommendations/restaurants` | Ranked restaurant recommendations with ETA, rating, cuisine & preference match                                       |
| `GET`  | `/api/v1/recommendations/trending`    | Top-rated available dishes respecting caller's dietary & allergy profile                                             |
| `POST` | `/api/v1/recommendations/feedback`    | Records `LIKE`, `DISLIKE`, `FAVOURITE`, `UNFAVOURITE`, `DISMISS` on `DISH`/`RESTAURANT`, or `RESET` on `PREFERENCES` |

Common query params: `city`, `cuisine`, `mealSlot` (`breakfast`/`lunch`/`snacks`/`dinner`/`any`), `maxBudget`, `maxDeliveryMinutes`, `weather` (`hot`/`rainy`/`cold`/`clear`), `spiceLevel` (0–5), `dietaryOverride`, `excludeAllergens` (CSV), `quickDelivery`, `personalizationStrength` (0–1), `limit` (1–50).

Docs: [RECOMMENDATION_ENGINE.md](RECOMMENDATION_ENGINE.md), [RECOMMENDATION_EVALUATION.md](RECOMMENDATION_EVALUATION.md).

## Phase 9.4 — User Food Analytics & Personalization APIs

All endpoints require a valid JWT for an active account (`401` otherwise) and strictly scope queries to `req.auth.userId`. Optional query parameters: `preset` (`week` | `month` | `year` | `all`), `from` (ISO date), `to` (ISO date). See [ANALYTICS_AND_PERSONALIZATION.md](./ANALYTICS_AND_PERSONALIZATION.md) for metric formulas and scoring weights.

- `GET /api/v1/analytics/overview`
- `GET /api/v1/analytics/orders`
- `GET /api/v1/analytics/spending`
- `GET /api/v1/analytics/cuisines`
- `GET /api/v1/analytics/preferences`
- `GET /api/v1/analytics/insights`
- `GET /api/v1/personalization/profile`
- `GET /api/v1/personalization/explanations`

## Phase 9.5 — Health, Readiness & Operational Metrics

- `GET /health/live` and `GET /api/v1/health/live` — lightweight process liveness (`200 OK`, no DB query).
- `GET /health/ready` and `GET /api/v1/health/ready` — dependency readiness check (`SELECT 1` with `3s` timeout; `200` when ready, `503` when DB unavailable; optional AI/weather providers report `disabled` without failing readiness).
- `GET /health` and `GET /api/v1/health` — safe operational summary (backward compatible).
- `GET /metrics` and `GET /api/v1/metrics` — bounded-cardinality latency/error/timeout/slow-request metrics (**strictly ADMIN JWT required**; `401`/`403` otherwise).
- All error responses include `requestId` (mirrored on `X-Request-Id` / `X-Correlation-Id`). Stack traces are emitted only when `NODE_ENV === 'development'`.

See [OBSERVABILITY_AND_RELIABILITY.md](./OBSERVABILITY_AND_RELIABILITY.md) for logging, redaction, rate limits, graceful shutdown, database review, and performance baselines.
