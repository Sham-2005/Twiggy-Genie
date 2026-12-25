# Recommendation Evaluation — Twiggy Genie X (Phase 7)

## 1. Suite Composition

Located in `tests/evaluations/recommendation-eval.test.ts` (**51 deterministic evaluation scenarios**):

- **7 allergen exclusion scenarios:** `peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `shellfish`, `egg` (rejected even when dish rating is `4.9–5.0`).
- **5 dietary compatibility scenarios:** `veg`, `vegan`, `egg`, `jain`, `nonveg`.
- **5 budget scenarios:** `₹100`, `₹150`, `₹200`, `₹300`, `₹500`.
- **20 context matrix scenarios:** 5 meal slots (`breakfast`, `lunch`, `snacks`, `dinner`, `any`) × 4 weather conditions (`hot`, `rainy`, `cold`, `clear`).
- **Availability, ETA, distance, empty results:** closed restaurant excluded, unavailable dish excluded, `maxDeliveryMinutes` respected, empty city handled safely.
- **Personalization & feedback:** single-order damping verified, `FAVOURITE`/`DISMISS` applied, `RESET` clears learned state, cold-start user returns valid ranked items, explicit cuisine preference boosted.
- **Security invariants:** prompt-injection control chars sanitized + `untrustedDataNotice` included, profile allergies cannot be dropped by request override, missing allergen metadata rejected when user has allergies, per-user cache strictly isolated.

## 2. Running Evaluations

```bash
pnpm exec vitest run tests/evaluations/recommendation-eval.test.ts
```

No external paid APIs are called during automated evaluations.
