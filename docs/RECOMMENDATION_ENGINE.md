# Recommendation Engine — Twiggy Genie X (Phase 7)

## 1. Architecture

Implemented inside **`packages/recommendation-engine` (`@twiggy/recommendation-engine`)**, completely independent of the web frontend:

- `src/evaluators/safety.ts` — hard dietary, allergen, availability, and untrusted-text sanitization rules applied **before** scoring.
- `src/processors/feedback.ts` — aggregates `LIKE`, `DISLIKE`, `FAVOURITE`, `UNFAVOURITE`, `DISMISS`, and `RESET` signals into bounded adjustments (`[-0.5, +0.5]`).
- `src/processors/preferences.ts` — merges explicit profile settings with logarithmically dampened order-history learning (`min(1, log2(1 + count) / 3)` so a single order is never permanent).
- `src/scoring/context-scorer.ts` — meal-slot (`breakfast`, `lunch`, `snacks`, `dinner`), quick-delivery, and optional weather (`hot`, `rainy`, `cold`, `clear`) bonuses.
- `src/scoring/explanation.ts` — truthful catalog-grounded explanations per recommendation.
- `src/ranking/dish-ranker.ts` & `src/ranking/restaurant-ranker.ts` — hybrid content-based + rule-based + weighted scoring normalized to `0..100`.
- `src/cache.ts` — `UserScopedRecommendationCache` partitioned strictly per `userId` (default TTL `300s`, invalidated on profile/allergy/diet/feedback updates).
- `src/service.ts` — `RecommendationEngine` orchestrator.

## 2. Weighted Ranking Formula

Hard safety rules (availability, diet, catalog allergens, missing allergen metadata when user has allergies, explicit budget, city, cuisine, max ETA) run **first** — a high score can never override an allergy or dietary conflict.

| Factor                                                |     Weight |
| ----------------------------------------------------- | ---------: |
| `dietaryCompatibility`                                |     `0.16` |
| `cuisinePreference`                                   |     `0.15` |
| `preferenceMatch` (spice, damped history, favourites) |     `0.16` |
| `restaurantRating`                                    |     `0.12` |
| `dishRating`                                          |     `0.12` |
| `distance`                                            |     `0.08` |
| `deliveryEta`                                         |     `0.08` |
| `priceCompatibility`                                  |     `0.08` |
| `availability`                                        |     `0.05` |
| **Total Base Weight**                                 | **`1.00`** |

Optional additive modifiers: context bonus (`+0.00` to `+0.11`) and bounded feedback adjustment, clamped to `[0, 1]` and scaled to `0..100`.

## 3. Caching & Invalidation

- `UserScopedRecommendationCache` isolates entries strictly by `userId` + normalized query key (never shared across users).
- Automatically invalidated when a user calls `PATCH /users/me/profile`, `PUT /users/me/dietary-preferences`, `PUT /users/me/allergies`, or `POST /recommendations/feedback`.

## 4. Storage Reuse

No duplicate database tables were added:

- Previous order signals are read from existing `orders` / `order_items`.
- Feedback & favourite events are stored in existing `audit_logs` (`entityType: 'RecommendationFeedback'`).

## 5. Known Limitations

- Weather context is optional query input only (no paid external weather API).
- Allergen checks rely on catalog metadata only (`SAFETY_DISCLAIMER` clarifies recommendations do not guarantee medical safety or lab-certified allergen absence).
- Cache is in-memory per API instance; multi-instance deployments should use Redis.
