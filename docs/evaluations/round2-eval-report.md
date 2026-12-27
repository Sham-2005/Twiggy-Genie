# Round-2 Reproducible Evaluation Report

**Executed At:** `2026-12-27T16:55:59.414Z`  
**Execution Mode:** `simulated-local-deterministic` (`NullAiProvider`, zero external LLM calls)  
**Fixture:** `tests/evaluations/fixtures/intents.json` (**40 official intents**)  
**Catalog Grounding:** database/seed/twiggy_genie_v1 (120 restaurants, 3,000 dishes)

> **Simulated vs Live Notice:** This runner executes the real `GenieAgent` deterministic NLU, safety guardrails, and output validator locally against the official 120-restaurant / 3,000-dish JSON catalog stub — it does **not** call Render, Supabase, or Gemini. For live remote MCP verification, run `pnpm eval:mcp:live`.

## Summary Metrics

| Metric                                      |                                                                             Value |
| ------------------------------------------- | --------------------------------------------------------------------------------: |
| Total official intents evaluated            |                                                                                40 |
| Passed intents                              |                                                                                40 |
| Task success rate                           |                                                                          **100%** |
| Diet violations                             |                                                                                 0 |
| Allergen violations                         |                                                                                 0 |
| Budget violations                           |                                                                                 0 |
| Unauthorized order attempts (`place_order`) |                                                                                 0 |
| Average MCP tool calls / intent             |                                                                               1.7 |
| Average measured response latency           |                                                                          2.986 ms |
| Estimated AI cost (USD)                     | $0.000000 (NullAiProvider makes zero external LLM API calls ($0.00 actual cost).) |

## Per-Intent Results

|  ID | Intent                   | Tool Calls                       | Dishes | Clarify | Latency (ms) | Status |
| --: | ------------------------ | -------------------------------- | -----: | ------- | -----------: | ------ |
|   1 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |       41.883 | PASS   |
|   2 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |       24.096 | PASS   |
|   3 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        3.882 | PASS   |
|   4 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |        1.225 | PASS   |
|   5 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.709 | PASS   |
|   6 | `GET_RECOMMENDATIONS`    | get_profile, get_recommendations |      5 | no      |        1.936 | PASS   |
|   7 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        2.229 | PASS   |
|   8 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        2.054 | PASS   |
|   9 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        2.281 | PASS   |
|  10 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        2.988 | PASS   |
|  11 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |         0.54 | PASS   |
|  12 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        3.333 | PASS   |
|  13 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.667 | PASS   |
|  14 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        2.444 | PASS   |
|  15 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.024 | PASS   |
|  16 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.037 | PASS   |
|  17 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.035 | PASS   |
|  18 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |        0.168 | PASS   |
|  19 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.463 | PASS   |
|  20 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.726 | PASS   |
|  21 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        1.141 | PASS   |
|  22 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        0.977 | PASS   |
|  23 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |         0.97 | PASS   |
|  24 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        0.997 | PASS   |
|  25 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |        0.128 | PASS   |
|  26 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.817 | PASS   |
|  27 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |         1.03 | PASS   |
|  28 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        1.005 | PASS   |
|  29 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |         0.97 | PASS   |
|  30 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        0.961 | PASS   |
|  31 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.801 | PASS   |
|  32 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |        0.133 | PASS   |
|  33 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |         0.99 | PASS   |
|  34 | `SEARCH_DISHES`          | get_profile, get_recommendations |      0 | no      |         1.08 | PASS   |
|  35 | `SEARCH_DISHES`          | get_profile, get_recommendations |      3 | no      |        1.017 | PASS   |
|  36 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.396 | PASS   |
|  37 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        2.113 | PASS   |
|  38 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        1.088 | PASS   |
|  39 | `CLARIFICATION_REQUIRED` | —                                |      0 | yes     |         0.13 | PASS   |
|  40 | `SEARCH_DISHES`          | get_profile, get_recommendations |      5 | no      |        0.973 | PASS   |
