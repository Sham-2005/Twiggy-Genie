# Evaluations — Twiggy Genie X

This directory holds reproducible automated evaluations for **Twiggy Genie X**. Results are strictly categorized into **offline deterministic**, **mocked HTTP**, and **live production** modes so metrics are never conflated.

## Commands

```bash
# 1. Offline deterministic 40-intent runner (NullAiProvider + official 120R/3000D JSON catalog)
pnpm eval:run

# 2. All Vitest evaluation suites (official 40, held-out 8, multilingual 72, rec 51, context, MCP contract invariants)
pnpm exec vitest run tests/evaluations

# 3. Non-destructive live Remote MCP evaluator (never places real orders)
pnpm eval:mcp:live
# Once commit 6990b1d+ is deployed to Render, exercise POST /api/eval/token directly:
node scripts/mcp-live-eval.mjs --use-eval-token
```

## Suites & Mode Breakdown

| File / Script                                            | Mode                                  | External Calls           | What It Measures                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------- | ------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/run-evaluation.mjs` (`pnpm eval:run`)           | **Offline deterministic**             | None (`NullAiProvider`)  | Runs all `40` official intents in `fixtures/intents.json` against the official `database/seed/twiggy_genie_v1` JSON catalog. Reports task success, diet/allergen/budget violations, unauthorized `place_order` attempts, avg MCP tool calls, real measured latency, and `$0` AI cost. Outputs `docs/evaluations/round2-eval-report.json` & `.md`.                                      |
| `tests/evaluations/genie-eval.test.ts`                   | **Offline deterministic**             | None (`NullAiProvider`)  | Official `40` intents + `8` held-out ambiguity/injection/context/cart tests.                                                                                                                                                                                                                                                                                                           |
| `tests/evaluations/multilingual-genie-eval.test.ts`      | **Offline deterministic**             | None (`NullAiProvider`)  | `72` curated English (`19`), Hindi Devanagari (`26`), and Hinglish (`27`) cases (`100%` lang & intent).                                                                                                                                                                                                                                                                                |
| `tests/evaluations/recommendation-eval.test.ts`          | **Offline deterministic**             | None                     | `51`-scenario dietary, allergen, budget, weather/meal-slot, and sanitization matrix.                                                                                                                                                                                                                                                                                                   |
| `tests/evaluations/context-recommendations-eval.test.ts` | **Offline deterministic**             | None                     | Time-of-day, Indian seasons, weather coordinate rounding/cache, late-night filtering.                                                                                                                                                                                                                                                                                                  |
| `tests/evaluations/mcp-contract-invariants.test.ts`      | **Mocked local HTTP**                 | Localhost only           | Real Express `/mcp` router with isolated mock adapter verifying all `8` mandatory tools and every invariant (auth `401`, hijack `403`, forged price ignored, diet/allergen checks, closed restaurant `409`, confirmation expiry `410`, replay `409`, `explicitConfirm: false`, high-value `> ₹2,000`, `track_order`, `cancel_order`, prompt-injection notice).                         |
| `scripts/mcp-live-eval.mjs` (`pnpm eval:mcp:live`)       | **Live production** (non-destructive) | Render `/mcp` + Supabase | Verifies live auth rejection, hijack `403`, `13` tools, diet/allergen filtering, closed restaurant block, forged-price ignoring, cart isolation, expiring preview, `explicitConfirm: false` refusal, invalid confirmation refusal, `DELETE /mcp` cleanup, and account deactivation (`401`). Real `place_order`/`track_order`/`cancel_order` mutations are intentionally marked `SKIP`. |

## Latest Recorded Results

- **`pnpm eval:run` (offline deterministic):** `40/40` (**100%**), `0` diet violations, `0` allergen violations, `0` budget violations, `0` unauthorized orders, `1.7` avg MCP tool calls, `2.986 ms` avg latency, `$0.000000` AI cost. See [`docs/evaluations/round2-eval-report.md`](../../docs/evaluations/round2-eval-report.md).
- **`pnpm eval:mcp:live` (live Render `/mcp`):** `18` PASS, `0` FAIL, `3` SKIP (real order mutations skipped per production safety policy). See [`docs/evaluations/round2-mcp-live-report.json`](../../docs/evaluations/round2-mcp-live-report.json).
- **Disclaimer:** Catalog allergen enforcement is based on dataset records, not lab-certified allergen-free guarantees.
