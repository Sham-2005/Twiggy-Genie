# User Food Analytics & Advanced Personalization (Phase 9.4)

## Overview

Phase 9.4 adds user-scoped food analytics (`/analytics`) and extends the existing `@twiggy/recommendation-engine` with exponential recency weighting, persisted favorites integration, and preference confidence indicators. **No database migrations were required** — all metrics derive from existing persisted records (`Order`, `OrderItem`, `Restaurant`, `Dish`, `FoodCategory`, `FavoriteDish`, `FavoriteRestaurant`, `UserProfile`, `AuditLog`).

## Metric Calculations

All calculations execute strictly against the authenticated user's persisted records (`userId` derived from JWT only; client-supplied `userId` params are ignored) using `Asia/Kolkata` timezone buckets:

- **Completed vs Cancelled Orders:** Orders with `status === 'CANCELLED'` are tracked separately (`cancelledOrders`) and **excluded** from `completedOrders`, `totalSpendingPaise`, `averageOrderValuePaise`, cuisine/dish/restaurant distributions, and spend charts.
- **Total Spending:** Sum of `totalPaise` across completed orders in the selected date range (exact integer paise, INR).
- **Average Order Value (AOV):** `Math.round(totalSpendingPaise / completedOrders)` when `completedOrders > 0`, otherwise `0`.
- **Ordering Frequency:** `completedOrders / spanWeeks` (`spanWeeks >= 1`) when at least 2 completed orders exist (or 1 order within a bounded range); otherwise `null`.
- **Explicit vs Behavioral Preferences:** Saved `FavoriteDish` / `FavoriteRestaurant` rows and profile settings remain separate from order-derived counts. Viewing a dish is never recorded as liking it.
- **Dietary Observations:** Informational catalog metadata comparisons only (`VEG` / `EGG` / `NONVEG`, `jainFriendly`). Missing allergen metadata is never reported as allergen consumption, and no medical advice is produced.

## Personalization Scoring Model

Existing weighted model in `packages/recommendation-engine`:

- Hard safety filters run **first** (open/orderable restaurant & dish, explicit dietary preference, saved allergy exclusions including `allergenDataSource === 'missing'`, budget ceiling, city, cuisine, ETA limit). Behavioral signals can **never** override hard safety filters.
- Scoring formula:
  `score = clamp(sum(factor_i * weight_i) + contextBonus + feedbackAdjustment, 0, 1) * 100`
- Default weights (`DEFAULT_RECOMMENDATION_WEIGHTS`):
  - `dietaryCompatibility`: `0.16`
  - `cuisinePreference`: `0.15`
  - `preferenceMatch`: `0.16`
  - `restaurantRating`: `0.12`
  - `dishRating`: `0.12`
  - `distance`: `0.08`
  - `deliveryEta`: `0.08`
  - `priceCompatibility`: `0.08`
  - `availability`: `0.05`
- **Recency Decay:** When `OrderHistorySignalItem.placedAt` is present, each item quantity is weighted by `exp(-ageDays / 30)` before damping via `min(1, log2(1 + weightedCount) / 3)`.
- **Confidence Levels (`computePreferenceConfidence`):**
  - `LOW`: Insufficient activity (`signalScore < 3` and `< 2` completed orders).
  - `MEDIUM`: Repeated activity or saved favorites (`signalScore >= 3` or `completedOrders >= 2`).
  - `HIGH`: Consistent repeat ordering (`>= 5` completed orders with favorites/feedback, or `>= 8` completed orders).

## API Endpoints (JWT Required)

All endpoints accept optional `?preset=week|month|year|all&from=<ISO>&to=<ISO>` (rejects invalid dates, `from > to`, and ranges `> 5 years` with `400 INVALID_DATE_RANGE`). Deactivated users are rejected with `401 ACCOUNT_DISABLED`.

- `GET /api/v1/analytics/overview`
- `GET /api/v1/analytics/orders`
- `GET /api/v1/analytics/spending`
- `GET /api/v1/analytics/cuisines`
- `GET /api/v1/analytics/preferences`
- `GET /api/v1/analytics/insights`
- `GET /api/v1/personalization/profile`
- `GET /api/v1/personalization/explanations`

## Privacy & Genie Integration

- `ANALYTICS_QUERY` handles EN/HI/Hinglish analytics questions (`top_cuisine`, `monthly_spend`, `frequent_dishes`, `favorite_restaurants`, `food_preferences`) directly from `AnalyticsService`.
- **Zero third-party LLM transfer:** `factSummaryForLlm` stays `null` for `ANALYTICS_QUERY` turns so personal spending and order histories are never forwarded to Gemini or external AI providers.
- All 13 existing MCP tool contracts remain unchanged.

## Caching & Invalidation

- `AnalyticsService` uses a short-lived user-scoped cache (`120s` TTL), strictly partitioned by `userId`.
- Invalidated automatically on order placement/cancellation, group order placement, favorite add/remove, recommendation feedback, and profile/preference updates.

## Known Limitations

- Analytics queries scan up to the most recent `500` orders per user per date range (bounded projection with minimal columns).
- Charts are rendered via accessible, zero-dependency SVG/HTML components rather than a heavyweight charting library.
- Existing `0003_cart_orders_coupons` remote migration drift entry remains untouched.
