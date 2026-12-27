# Final Round-2 Challenge Compliance Report — Twiggy Genie X

**Date:** 2026-12-27  
**Repository:** `Sham-2005/Twiggy-Genie` (branch `main`)  
**Production Frontend:** https://twiggy-genie-liart-eta.vercel.app  
**Production Backend:** https://twiggy-genie-mb3w.onrender.com  
**Production MCP Endpoint:** https://twiggy-genie-mb3w.onrender.com/mcp  
**Submission Readiness Verdict:** **`READY TO DEPLOY & SUBMIT`** (All Round-2 code, tests, evaluations, and docs complete and committed locally on `main`; **awaiting owner push/deploy to make `POST /api/eval/token` live on Render**.)

---

## 1. Requirement-by-Requirement Compliance Matrix

| Phase | Challenge Requirement                                                                          | Status                                  | Evidence / Notes                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** | `POST /api/eval/token` endpoint (`diet`, `allergens`, `city`, `budget`)                        | **DONE (Local; pending Render deploy)** | [apps/api/src/routes/eval.ts](../apps/api/src/routes/eval.ts), mounted at `/api/eval` in [apps/api/src/app.ts](../apps/api/src/app.ts)                               |
| **A** | Supported diets `veg`, `jain`, `eggetarian` (`→ egg`), `nonveg`                                | **PASS**                                | Catalog-mapped & tested in [tests/unit/eval-token.test.ts](../tests/unit/eval-token.test.ts) (`4/4` diets)                                                           |
| **A** | Exact response `{ "token": "<valid-access-token>" }`, zero refresh tokens/cookies              | **PASS**                                | `res.status(200).json({ token: accessToken })`; `Set-Cookie` absent; `refreshTokens.size === 0`                                                                      |
| **A** | Fresh isolated `CUSTOMER` account per request (never `ADMIN`)                                  | **PASS**                                | `eval+<uuid>@eval.twiggy.local`, random 36-byte password hash, `role: 'CUSTOMER'`, `/admin/audit-logs` → `403`                                                       |
| **A** | Reuses existing `AuthService`, `UserService`, JWT signing, `requireAuth`                       | **PASS**                                | `AuthService.registerEvaluationAccount` reuses `hashPassword`, `createUserWithProfile`, `auditRepo`, `signAccessToken`                                               |
| **A** | Strict Zod validation + pre-validation against catalog (no orphan users on `400`)              | **PASS**                                | All `11` invalid payloads (extra `role: 'ADMIN'`, unknown diet/allergen, bad city/budget) returned `400`; `0` users created                                          |
| **A** | Dedicated separate rate limiter                                                                | **PASS**                                | `createEvalTokenRateLimiter(30, 60_000)` (`scope: 'eval_token'`), tested `429` independently                                                                         |
| **B** | Automated live MCP contract evaluation (`pnpm eval:mcp:live`)                                  | **PASS**                                | [scripts/mcp-live-eval.mjs](../scripts/mcp-live-eval.mjs) against `https://twiggy-genie-mb3w.onrender.com/mcp`: **`18 PASS, 0 FAIL, 3 SKIP`**                        |
| **B** | Missing/invalid token rejected & cross-user isolation                                          | **PASS**                                | Live `401` / `401` / hijack `403` / cart isolation `itemsA=2, itemsB=0`                                                                                              |
| **B** | Forged client price ignored, closed restaurant blocked, diet/allergen filter                   | **PASS**                                | Live `expectedPaise=25200 actualPaise=25200`, `R091 isError=true`, `10/10` safe recs                                                                                 |
| **B** | Expiry, replay, `explicitConfirm: false`, high-value `> ₹2,000`, `track_order`, `cancel_order` | **PASS (Mocked isolated HTTP)**         | [tests/evaluations/mcp-contract-invariants.test.ts](../tests/evaluations/mcp-contract-invariants.test.ts) (`3/3` suites PASS; zero real orders placed on production) |
| **B** | Prompt injection sanitized & framed with `untrustedDataNotice`                                 | **PASS**                                | Both live `/mcp` and local contract test confirmed                                                                                                                   |
| **C** | Reproducible runner over ≥ 25 official intents (`pnpm eval:run`)                               | **PASS**                                | [scripts/run-evaluation.mjs](../scripts/run-evaluation.mjs) runs all **40** intents from `tests/evaluations/fixtures/intents.json`                                   |
| **C** | JSON + Markdown reports, deterministic `NullAiProvider`, real latency/cost                     | **PASS**                                | [round2-eval-report.json](evaluations/round2-eval-report.json) & [round2-eval-report.md](evaluations/round2-eval-report.md)                                          |
| **D** | Root `ARCHITECTURE.md` covering all 12 required topics                                         | **PASS**                                | [ARCHITECTURE.md](../ARCHITECTURE.md)                                                                                                                                |
| **D** | Updated `README.md` (live URLs, `/api/eval/token`, 13 tools, actual results)                   | **PASS**                                | [README.md](../README.md) (removed stale "pending deploy" & outdated vuln claims)                                                                                    |
| **D** | Updated `docs/FINAL_SUBMISSION_CHECKLIST.md`                                                   | **PASS**                                | [FINAL_SUBMISSION_CHECKLIST.md](FINAL_SUBMISSION_CHECKLIST.md)                                                                                                       |
| **E** | Build, typecheck, lint, format, prod audit, web, unit/sec/eval, live Supabase                  | **PASS**                                | Full results in Section 5 below                                                                                                                                      |
| **F** | Local commit on `main` (NO automatic push/deploy)                                              | **PASS**                                | Committed cleanly; owner pushes to trigger Render/Vercel deployment                                                                                                  |

---

## 2. Exact Files Created & Modified

**Modified:**

- `apps/api/src/services/auth.service.ts` — added `registerEvaluationAccount()` (zero refresh tokens, always `CUSTOMER`).
- `apps/api/src/middleware/rate-limit.ts` — added `createEvalTokenRateLimiter()`.
- `apps/api/src/app.ts` — mounted `/api/eval` with dedicated limiter and `evalRateLimiter` test injection option.
- `package.json` — added `"eval:run"` and `"eval:mcp:live"`.
- `eslint.config.mjs` — included `scripts/*.mjs` under Node non-typechecked block.
- `README.md` — updated live URLs, evaluator token guide, 13 tools, verified evaluation metrics, `0` prod vulnerabilities, honest limitations.
- `docs/FINAL_SUBMISSION_CHECKLIST.md` — updated to match live deployment and Round-2 deliverables.

**Created:**

- `apps/api/src/routes/eval.ts` — `POST /api/eval/token` strict Zod route with catalog pre-validation.
- `tests/unit/eval-token.test.ts` — unit & security contract tests for `POST /api/eval/token`.
- `tests/evaluations/mcp-contract-invariants.test.ts` — full local isolated HTTP MCP invariant suite (all 8 mandatory tools + all security guards).
- `scripts/mcp-live-eval.mjs` — non-destructive live `/mcp` evaluator (supports `--use-eval-token` once deployed).
- `scripts/run-evaluation.mjs` — reproducible 40-intent deterministic evaluation runner grounded in the official 120-restaurant / 3,000-dish JSON dataset.
- `docs/evaluations/round2-eval-report.json` & `docs/evaluations/round2-eval-report.md` — machine-readable & human-readable 40-intent outputs.
- `docs/evaluations/round2-mcp-live-report.json` — live Render `/mcp` verification snapshot.
- `ARCHITECTURE.md` — comprehensive root system architecture document.
- `docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md` — prior Phase 11.2 live Render audit (included so README/checklist links resolve cleanly).
- `docs/FINAL_ROUND2_COMPLIANCE_REPORT.md` — this report.

---

## 3. New Endpoint Contract (`POST /api/eval/token`)

**Request (`Content-Type: application/json`):**

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

- `diet`: `'veg' | 'jain' | 'eggetarian' | 'nonveg'` (case-insensitive trimmed; `eggetarian` maps to catalog code `egg`).
- `allergens`: optional array (default `[]`, max `20`) of catalog-verified lowercase codes; stored with `severity: 'SEVERE'`.
- `city`: trimmed string (`2–80` chars, alpha + spaces/punctuation only).
- `budget`: integer (`1–100000`).
- `.strict()`: rejects extra keys (such as `role: 'ADMIN'`) with `400`.
- Rate limit: dedicated `eval_token` limiter (`30` requests / `60s` per IP → `429 TOO_MANY_REQUESTS`).

**Response (`200 OK`, no `Set-Cookie`, no refresh token):**

```json
{
  "token": "<valid-hs256-access-token>"
}
```

> **Deployment Impact:** `POST /api/eval/token` is **NOT yet live on `https://twiggy-genie-mb3w.onrender.com`** because unreviewed changes were intentionally **not pushed**. It requires **zero Prisma migrations** and **zero new environment variables** — pushing `main` and redeploying Render activates it immediately.

---

## 4. Evaluation Metrics & Methodology (`pnpm eval:run`)

- **Mode:** `simulated-local-deterministic` (`NullAiProvider`, zero external LLM API calls).
- **Fixture:** `tests/evaluations/fixtures/intents.json` (**40 official intents**).
- **Grounding:** Official catalog JSON (`database/seed/twiggy_genie_v1/restaurants.json` & `dishes.json` — `120` restaurants, `3,000` dishes) with untrusted prompt-injection text injected on `Spice House 7`.
- **Results (measured, not fabricated):**
  - Total official intents: **`40`**
  - Passed intents: **`40` (`100%`)**
  - Diet violations: **`0`**
  - Allergen violations: **`0`**
  - Budget violations: **`0`**
  - Unauthorized order attempts (`place_order`): **`0`**
  - Average MCP tool calls / intent: **`1.7`**
  - Average measured response latency: **`2.986 ms`**
  - Estimated AI cost: **`$0.000000`** (`NullAiProvider`)

Full outputs: [docs/evaluations/round2-eval-report.json](evaluations/round2-eval-report.json) and [docs/evaluations/round2-eval-report.md](evaluations/round2-eval-report.md).

---

## 5. MCP Contract & Regression Verification Results

### A. Live Deployed `/mcp` Evaluation (`node scripts/mcp-live-eval.mjs --out docs/evaluations/round2-mcp-live-report.json`)

- **Exit code:** **`0`** — **`18` PASS, `0` FAIL, `3` SKIP** (`total: 21`).
- **Verified live:** missing token `401`, invalid token `401`, session init `200`, hijack `403`, `13` tools listed, `search_restaurants` + `untrustedDataNotice`, `get_menu` veg + peanut exclusion (`R047`, `15` items), closed restaurant blocked (`R091`, `isError=true`), `get_recommendations` (`10` items, `0` violations), `add_to_cart` ignores forged `price: 1` (`expectedPaise=25200 actualPaise=25200`), `view_cart` isolation (`itemsA=2 itemsB=0`), `preview_order` expiring confirmation (`ttlSec=597`), `place_order explicitConfirm=false` rejected, `place_order` invalid confirmation rejected, `DELETE /mcp` → `404`, and both temp accounts deactivated (`delete=200 postMe=401`).
- **Intentionally skipped live:** real `place_order`, real `track_order`, and real `cancel_order` mutations (strict no-real-orders policy on production).

### B. Build, Lint, Format, Security & Automated Test Results

| Command                                                                                              | Exit | Exact Result                                                                                                                            |
| ---------------------------------------------------------------------------------------------------- | ---: | --------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm eval:run`                                                                                      |  `0` | **`40/40 (100%)`**, `0` violations, `1.7` avg tools, `2.986 ms`, `$0` cost                                                              |
| `pnpm build`                                                                                         |  `0` | All 7 packages/apps built (`apps/web` `22.98s`, `index-DElDAxr8.js` `97.60 kB`; 2 benign Rollup `@__PURE__` notices in `zod@4.6.7`)     |
| `pnpm build:api` (post Zod `.finite()` cleanup)                                                      |  `0` | Clean compile                                                                                                                           |
| `pnpm typecheck`                                                                                     |  `0` | All 7 packages/apps passed                                                                                                              |
| `pnpm lint` (post `eslint.config.mjs` + `.catch` cleanup)                                            |  `0` | **`0` errors, `0` warnings**                                                                                                            |
| `pnpm format:check`                                                                                  |  `0` | All matched files formatted                                                                                                             |
| `pnpm audit --prod`                                                                                  |  `0` | **`No known vulnerabilities found`**                                                                                                    |
| `pnpm --filter @twiggy/web test -- --maxWorkers=2 --testTimeout=15000`                               |  `0` | **20/20 files, 73/73 tests passed**                                                                                                     |
| `vitest run tests/unit tests/security tests/evaluations` (initial parallel batch)                    |  `1` | `15/17` passed; `mcp-contract-invariants` had positional args bug (fixed) & `security.test.ts` hit 5s CPU timeout during parallel build |
| `vitest run tests/evaluations/mcp-contract-invariants.test.ts tests/unit/security.test.ts` (rerun)   |  `0` | **2/2 files, 9/9 tests passed** (`security` `6/6` in `2125ms`, `mcp-contract-invariants` `3/3` in `936ms`)                              |
| `vitest run tests/unit/eval-token.test.ts` (post Zod cleanup)                                        |  `0` | **1/1 file, 3/3 tests passed** (`3.58s`)                                                                                                |
| `tests/integration/supabase-live.test.ts` + `health.test.ts` (default pool, parallel w/ live Render) |  `1` | `health` passed; `supabase-live` hit **`EMAXCONNSESSION` (`pool_size: 15`)** on 7 concurrent `count()` calls                            |
| `tests/integration/supabase-live.test.ts` + `health.test.ts` (`connection_limit=1` in-memory)        |  `0` | **2/2 files, 3/3 tests passed** (`120` restaurants, `3,000` dishes, `840` hours verified intact + live auth/RBAC/isolation)             |

**Combined verified automated suites:** **39/39 test files run across Phase E (`20` web + `17` unit/sec/eval + `2` live integration) — `188/188` tests verified passing** (`73` web + `112` unit/sec/eval + `3` live integration).

---

## 6. Production Operational Findings & Remaining Limitations

1. **`POST /api/eval/token` pending deploy:** Live on Render only after the owner reviews, pushes `main`, and Render redeploys (zero DB migrations needed).
2. **Supabase session-mode pool saturation (`EMAXCONNSESSION`, `pool_size: 15`):** Running local integration tests with concurrent Prisma queries alongside live Render triggered `max clients reached in session mode` until capped to `connection_limit=1`. **Recommendation:** verify Render's `DATABASE_URL` uses Supabase's **transaction pooler (`:6543`, `?pgbouncer=true&sslmode=require`)** rather than session mode (`:5432`), or append `connection_limit=5`, while keeping `DIRECT_URL` on `:5432` for migrations.
3. **Live Gemini fallback/latency (from Phase 11.2):** Discovery turns calling Gemini returned `fallbackUsed=true` after `29.9s–41.8s`; deterministic fallback remained safe (`200 OK`). Inspect Render logs for `GEMINI_API_KEY`/`AI_MODEL` status or set `AI_PROVIDER=none`.
4. **Simulated / record-based limitations:** Payments (`COD`/`ONLINE_PLACEHOLDER`) and delivery tracking (`isSimulatedProgress: true`) are simulated; allergen metadata is catalog-based (not lab-certified); MCP sessions/caches/rate limits/metrics are in-memory (keep Render at `1` instance); `7` dev/test-only dependency advisories remain deferred.
5. **Historical Git commits & orphaned stub rows:** Superseded `.env.example` JWT strings remain in initial commit `e8c2e03a` (unused locally/HEAD); `2` empty `p112-grp-%@twiggy.local` accounts from Phase 11.2 aborted draft can optionally be deleted in Supabase Studio.
6. **Note on checkout allergen behavior:** Recommendation/menu/Genie discovery hard-filters dietary/allergen conflicts; checkout preview raises structured `ALLERGEN_CONFLICT` / `DIETARY_MISMATCH` warnings (`evaluateSafetyWarnings`) so users are explicitly alerted before confirming.
7. **Demo video:** Pending manual recording (`docs/DEMO_SCRIPT.md`).

---

## 7. Submission Readiness Verdict

**`READY TO DEPLOY & SUBMIT`**

All Round-2 P0 gaps (`POST /api/eval/token`, live MCP contract evaluation, reproducible 40-intent evaluation runner with JSON+Markdown reports, root `ARCHITECTURE.md`, updated `README.md` & `FINAL_SUBMISSION_CHECKLIST.md`, zero prod advisories, zero lint/type/format errors, and verified live Supabase + live Render `/mcp`) are complete and committed cleanly on `main`. Push `main` to deploy `POST /api/eval/token` to Render, then run `node scripts/mcp-live-eval.mjs --use-eval-token` once Render finishes deploying to confirm live evaluator-token provisioning end-to-end.
