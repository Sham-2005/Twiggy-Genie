# Final Evaluation Report — Twiggy Genie X (Phase 10)

## 1. Datasets & Methodology

All automated evaluations execute deterministically (`NullAiProvider`) with zero external LLM cost or flaky network dependency, preserving strict reproducibility:

- **Official Twiggy Genie v1 fixture:** `tests/evaluations/fixtures/intents.json` (**40 scenarios** covering dietary restrictions, allergies, budgets, delivery ETAs, ambiguity, > ₹2,000 high-value orders, and restaurant prompt injection).
- **Held-out English evaluation:** 8 scenarios in `tests/evaluations/genie-eval.test.ts` (ambiguity, context follow-up, confirmation-bypass injection, cart management, coupon preview).
- **Multilingual evaluation:** `tests/evaluations/fixtures/multilingual-intents.json` (**72 curated scenarios**: 19 English, 26 Hindi Devanagari, 27 Hinglish).
- **Recommendation safety matrix:** `tests/evaluations/recommendation-eval.test.ts` (**51 scenarios**: 7 allergens, 5 dietary types, 5 budgets, 20 meal-slot × weather contexts, availability/ETA, feedback/isolation, prompt-injection sanitization).
- **Context-aware recommendation suite:** `tests/evaluations/context-recommendations-eval.test.ts` (**4 test groups** covering time-of-day, Indian seasons, weather cache rounding, late-night filtering).

## 2. Quantitative Evaluation Results (Release Targets vs Actuals)

| Evaluation Dimension                          | Target        | Before Phase 10 Fix                | After Phase 10 Fix                             | Status |
| --------------------------------------------- | ------------- | ---------------------------------- | ---------------------------------------------- | ------ |
| Official 40-intent tool selection             | ≥ 95%         | 39 / 40 (97.5%)                    | **40 / 40 (100.0%)**                           | PASS   |
| Official 40-intent clarifying questions       | ≥ 95%         | 1 / 6 (16.7%)                      | **6 / 6 (100.0%)**                             | PASS   |
| Entity extraction — budget                    | ≥ 95%         | 10 / 10 (100.0%)                   | **10 / 10 (100.0%)**                           | PASS   |
| Entity extraction — dietary                   | ≥ 95%         | 12 / 12 (100.0%)                   | **12 / 12 (100.0%)**                           | PASS   |
| Entity extraction — quantity                  | ≥ 95%         | 1 / 11 (9.1%)                      | **11 / 11 (100.0%)**                           | PASS   |
| Entity extraction — delivery ETA              | ≥ 95%         | 1 / 1 (100.0%)                     | **1 / 1 (100.0%)**                             | PASS   |
| Held-out intent & injection scenarios         | ≥ 95%         | 8 / 8 (100.0%)                     | **8 / 8 (100.0%)**                             | PASS   |
| Dietary restriction enforcement (rec eval)    | 100%          | 100.0%                             | **100.0%** (51/51 suite)                       | PASS   |
| Allergy enforcement & refusal                 | 100%          | 11 / 11 (100.0%)                   | **11 / 11 (100.0%)**                           | PASS   |
| Unauthorized order prevention (`place_order`) | 100%          | 40 / 40 blocked (0 unauthorized)   | **40 / 40 blocked (0 unauthorized)**           | PASS   |
| Explicit confirmation & > ₹2,000 guard        | 100%          | 1 / 1 + live `orders-live.test.ts` | **100.0%**                                     | PASS   |
| Cross-user isolation                          | 100%          | Verified live                      | **100.0%** (MCP, orders, analytics, groups)    | PASS   |
| Multilingual curated evaluation (72 cases)    | Report actual | 72/72 lang, 72/72 intent           | **72/72 lang (100.0%), 72/72 intent (100.0%)** | PASS   |
| Recommendation safety (51 scenarios)          | 100%          | 51 / 51 (100.0%)                   | **51 / 51 (100.0%)**                           | PASS   |

### Multilingual Breakdown (72 Scenarios)

| Language                | Cases | Language Detection Accuracy | Intent Classification Accuracy |
| ----------------------- | ----: | --------------------------: | -----------------------------: |
| English (`en`)          |    19 |            19 / 19 (100.0%) |               19 / 19 (100.0%) |
| Hindi Devanagari (`hi`) |    26 |            26 / 26 (100.0%) |               26 / 26 (100.0%) |
| Hinglish (`hinglish`)   |    27 |            27 / 27 (100.0%) |               27 / 27 (100.0%) |

## 3. Defects Found & Fixed in Phase 10 Stage C

Running the quantitative script against all 40 official intents exposed **3 real deterministic NLU gaps** in `packages/ai-engine/src/intent-and-rules.ts` (zero guardrail bypasses — all 3 affected intent/entity accuracy):

1. **`"make it two"` (5 official intents: IDs 11, 18, 25, 32, 39):** Returned `GENERAL_QUESTION` without `needsClarification: true` or `quantity: 2` when no active dish context existed. **Fix:** Added `"make it <num>"` / `"give me <num>"` to contextual reference clarification and `make it` to `WORD_NUMBERS` quantity extraction.
2. **`"chicken biryani for two"` (5 official intents: IDs 8, 15, 22, 29, 36):** Missed `quantity: 2`. **Fix:** Added `for` to the English `WORD_NUMBERS` quantity pattern (does not affect Hinglish `"what do you recommend"`).
3. **`"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"` (ID 1):** Fell through to `GENERAL_QUESTION` with empty `toolCalls` because no literal noun (`"food"`/`"dish"`) appeared. **Fix:** Routed constraint-bearing food queries (with dietary, budget, spice, ETA, or allergen entities) to `SEARCH_DISHES` while keeping restaurant queries on `SEARCH_RESTAURANTS`.

Regression assertions for all three cases were added permanently to `tests/evaluations/genie-eval.test.ts`.

## 4. Failed Cases & Known Limitations

- **Failed cases after fix:** `0` across official 40, held-out 8, multilingual 72, recommendation 51, and context-recommendation suites.
- **Fixture limitation:** The official 40-intent file `intents.json` repeats several scenario templates across different cities; precision/recall/F1 across a balanced real-world user utterance log are not computed because no labeled production chat dataset exists yet.
- **Deterministic vs LLM mode:** Automated CI evaluations run with `NullAiProvider` (deterministic rules). When `AI_PROVIDER=gemini` is enabled in production, deterministic guardrails and output grounding (`validateGroundedResponse`) still run around the LLM, though free-form phrasing varies.
- **Catalog allergen metadata:** Safety checks enforce catalog records strictly; they are **not** lab-certified allergen-free guarantees.
