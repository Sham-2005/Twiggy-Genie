# Twiggy Genie X

Production-deployed monorepo for **Twiggy Genie X** — an AI-powered food discovery and ordering platform engineered with deterministic safety guardrails, a Remote MCP server (`/mcp`, 13 tools), multilingual voice-enabled Genie (English, Hindi, Hinglish), group ordering, delivery visualization, food analytics, and production observability.

## 1. Project Overview

Twiggy Genie X connects a React 19 + Vite 6 single-page app to an Express 5 + Prisma 6 + Supabase PostgreSQL backend that simultaneously serves a REST API (`/api/v1/*`), an isolated evaluator-token endpoint (`/api/eval/token`), a Remote Streamable HTTP MCP server (`/mcp`), and a hybrid AI Genie agent.

## 2. Problem Statement

Conventional food apps bury discovery under manual filters, while naive LLM chatbots risk hallucinating prices, fabricating order IDs, leaking other users' data, obeying prompt injections embedded in catalog descriptions, or placing unsafe/unconfirmed orders that violate dietary or allergy restrictions.

## 3. Solution & Competitive Differentiation

- **Deterministic backend authority:** LLMs never decide prices, user identity, confirmation validity, or order state transitions.
- **Shared service core:** REST, Remote MCP (`/mcp`), and Genie execute the exact same authenticated backend services (`apps/api/src/services/`).
- **Safety-first ranking & checkout:** Hard dietary/allergen filters execute before scoring; checkout requires 10-minute SHA-256-bound `confirmationId` previews, `explicitConfirm: true`, and secondary confirmation above ₹2,000.
- **Multilingual + voice-first accessibility:** Automatic English, Hindi (Devanagari), and Hinglish detection with browser-native Web Speech STT/TTS.
- **Zero-LLM-leakage analytics:** Personal food spending analytics execute locally in PostgreSQL and never transmit personal spending records to external LLMs.

## 4. Live Production URLs

| Service                      | URL                                                          | Current Live Status                                                                                                   |
| ---------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Frontend (Vercel)**        | https://twiggy-genie-liart-eta.vercel.app                    | Live (`200 OK`, SPA deep links verified)                                                                              |
| **Backend API (Render)**     | https://twiggy-genie-mb3w.onrender.com                       | Live (`/health/live` & `/health/ready` → `200 OK`, `db=ok`)                                                           |
| **Remote MCP Endpoint**      | https://twiggy-genie-mb3w.onrender.com/mcp                   | Live (Streamable HTTP, unauth `401`, 13 tools verified)                                                               |
| **Evaluator Token Endpoint** | `POST https://twiggy-genie-mb3w.onrender.com/api/eval/token` | Implemented & tested locally on `main`; **awaiting push/redeploy to Render** (currently returns `404` on live Render) |

## 5. High-Level Architecture

See [ARCHITECTURE.md](ARCHITECTURE.md) for **10 Mermaid diagrams** covering system architecture, database ER schema, auth/JWT flow, MCP lifecycle, Genie decision flow, checkout confirmation, order lifecycle, group orders, recommendation engine, and deployment topology.

```text
Browser (Vercel SPA) / MCP Client
   │  HTTPS JSON / SSE + Bearer JWT + HttpOnly Refresh Cookie
   ▼
Express 5 Server (Render, Node 22.18.0)
   ├── /api/v1/*          REST Commerce, Auth, Groups, Analytics, Genie SSE
   ├── /api/eval/token    Isolated CUSTOMER evaluator provisioning
   ├── /mcp               Remote Streamable HTTP MCP (13 typed tools)
   └── /health/*,/metrics Observability probes & ADMIN-only metrics
   │
   ▼
Supabase PostgreSQL (Prisma 6, 7 migrations, 120 restaurants, 3,000 dishes)
```

## 6. Technology Stack

- **Monorepo:** `pnpm` workspaces, strict TypeScript `5.8`
- **Frontend (`apps/web`):** React 19, Vite 6, Tailwind CSS v4, React Router 7, Zustand, TanStack Query, React Hook Form + Zod (`4.6.7`), Framer Motion, Leaflet, Lucide React
- **Backend (`apps/api`):** Node.js 22+, Express 5, Zod (`4.6.7`), Helmet, CORS, `express-rate-limit`, `bcryptjs`, `jose`
- **Database (`database`):** Supabase PostgreSQL, Prisma ORM 6
- **AI & MCP:** `@modelcontextprotocol/sdk` (`1.32.3`), optional Google Gemini REST provider (`x-goog-api-key`) + deterministic `NullAiProvider` fallback
- **Quality:** ESLint (`strictTypeChecked`), Prettier, Vitest 3, Gitleaks

## 7. Application Features

- Food discovery, natural-language unified search, restaurant directory, operating-hour availability (`Asia/Kolkata`, including overnight schedules), dish details
- Registration/login, onboarding, profile, dietary preferences, allergies, saved addresses, password change, logout-all, anonymized account deletion
- Single-restaurant shopping cart with conflict modal, coupon engine, integer-paise pricing breakdown, 10-min checkout preview, > ₹2,000 secondary confirmation, idempotent order placement
- Order history, status timeline, simulated Leaflet delivery tracking map, customer cancellation (`PLACED`/`ACCEPTED`)
- AI Genie chat with SSE streaming, interactive commerce cards, English/Hindi/Hinglish detection, browser-native voice input & TTS
- Safety-first hybrid & context-aware recommendations (meal slot, season, optional key-less Open-Meteo weather)
- Group ordering with invite codes, expiry, cross-participant allergy checks, organizer-only checkout
- User food analytics dashboard (`/analytics`), notifications center, saved favorites
- Production observability: deep-redacting structured JSON logs, correlation IDs, `ADMIN`-only `/metrics`, `/health/live`, `/health/ready`, graceful shutdown, frontend `ErrorBoundary`, offline banner

## 8. Installation Instructions

```bash
git clone https://github.com/Sham-2005/Twiggy-Genie.git
cd Twiggy-Genie
pnpm install
pnpm build:packages
pnpm dev
```

Local ports: frontend `http://localhost:5173`, backend `http://localhost:4000`, MCP `http://localhost:4000/mcp`.

## 9. Environment Configuration

```bash
cp .env.example .env
```

`.env.example` contains **placeholders only** (zero secrets). Key variable groups (names only):

- **Runtime & CORS:** `NODE_ENV`, `NODE_VERSION`, `PORT`, `API_HOST`, `LOG_LEVEL`, `CORS_ORIGIN`, `COOKIE_SAME_SITE`
- **Database:** `DATABASE_URL` (transaction pooler `:6543`, `?pgbouncer=true&sslmode=require`), `DIRECT_URL` (`:5432` for Prisma migrations)
- **Auth:** `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (distinct 32+ char secrets via `openssl rand -hex 32`), `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`
- **Pricing:** `TAX_RATE_BPS`, `DELIVERY_FEE_BASE_PAISE`, `DELIVERY_FEE_PER_KM_PAISE`, `FREE_DELIVERY_THRESHOLD_PAISE`, `PLATFORM_FEE_PAISE`
- **AI & Context:** `AI_PROVIDER` (`gemini` or `none`), `AI_MODEL`, `GEMINI_API_KEY`, `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `WEATHER_PROVIDER` (`open_meteo` or `none`), `WEATHER_CACHE_TTL_SECONDS`, `RECOMMENDATION_CACHE_TTL_SECONDS`
- **Frontend (Vercel):** `VITE_API_BASE_URL` (`https://twiggy-genie-mb3w.onrender.com/api/v1`)

Full table: [docs/PRODUCTION_ENVIRONMENT.md](docs/PRODUCTION_ENVIRONMENT.md).

## 10. Database Schema & Seed Setup

```bash
pnpm db:generate
pnpm db:validate
pnpm db:migrate:status
pnpm db:seed   # Idempotent: 120 restaurants (R001–R120), 3,000 dishes (D0001–D3000), 840 hours
```

7 migrations (`0001_init` through `0007_group_orders`) are already applied on Supabase PostgreSQL. Use `pnpm db:migrate:deploy` only for forward migrations; never reset or truncate production data.

## 11. Test Account Instructions

- **Normal user flow:** Register any fresh account via the live UI (https://twiggy-genie-liart-eta.vercel.app/register) or `POST /api/v1/auth/register` (`{ email, password, fullName }`). Password hashing uses `bcryptjs` (cost 12) and public signup always creates `CUSTOMER`.
- **Clean up test accounts:** Users can deactivate/anonymize their own account from `/settings` or via `POST /api/v1/auth/delete-account` (`{ currentPassword, confirmation: "DELETE" }`).
- No shared hard-coded passwords or admin credentials are shipped in the repository.

## 12. Official Evaluation Token Instructions (`POST /api/eval/token`)

> Implemented & tested on `main`; becomes live on Render immediately after pushing and redeploying `main` (zero migrations needed).

```bash
curl -X POST https://twiggy-genie-mb3w.onrender.com/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

- **Supported `diet`:** `veg`, `jain`, `eggetarian` (mapped to catalog code `egg`), `nonveg`.
- **Response (`200 OK`):** `{ "token": "<valid-hs256-access-token>" }` (zero refresh tokens created, set, or returned).
- **Security:** Fresh isolated `CUSTOMER` account (`eval+<uuid>@eval.twiggy.local`), `SEVERE` allergen severity, `.strict()` Zod validation (rejects `role: "ADMIN"` and unknown catalog codes with `400` without creating orphan rows), separate rate limiter (`30 / 60s`).

## 13. REST API Reference Summary

Base path: `https://twiggy-genie-mb3w.onrender.com/api/v1` (full reference: [docs/API.md](docs/API.md)).

| Group            | Key Endpoints                                                                                                                                                                                                    | Auth                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| Health & Metrics | `GET /health/live`, `GET /health/ready`, `GET /health`, `GET /metrics`                                                                                                                                           | Public / `ADMIN` (`/metrics`)  |
| Evaluator        | `POST /api/eval/token` (outside `/api/v1`)                                                                                                                                                                       | Public (rate-limited `30/60s`) |
| Auth             | `POST /auth/register`, `/login`, `/refresh`, `/logout`, `/logout-all`, `/change-password`, `/delete-account`, `GET /auth/me`                                                                                     | Mixed                          |
| Profile & Prefs  | `GET/PATCH /users/me/profile`, `PUT /users/me/dietary-preferences`, `PUT /users/me/allergies`, CRUD `/users/me/addresses`, `GET /preferences/options`                                                            | Bearer JWT / Public options    |
| Discovery        | `GET /restaurants`, `/restaurants/nearby`, `/restaurants/:id`, `/restaurants/:id/menu`, `/dishes`, `/dishes/:id`, `/categories`, `GET /search?q=...`                                                             | Public                         |
| Recommendations  | `GET /recommendations`, `GET /recommendations/trending`, `POST /recommendations/feedback`                                                                                                                        | Bearer JWT                     |
| Cart & Orders    | `GET/DELETE /cart`, `POST /cart/items`, `PATCH/DELETE /cart/items/:id`, `POST /checkout/preview`, `/checkout/confirm`, `POST/GET /orders`, `GET /orders/:id`, `GET /orders/:id/track`, `POST /orders/:id/cancel` | Bearer JWT                     |
| Group Orders     | `GET/POST /groups`, `POST /groups/join`, `GET /groups/:id`, `PATCH /groups/:id/status`, `POST /groups/:id/leave`, CRUD items, `/checkout/preview`, `/confirm`, `/place`                                          | Bearer JWT                     |
| Genie AI         | `POST /genie/chat`, `POST /genie/chat/stream` (SSE), `GET/DELETE /genie/conversations/:id`                                                                                                                       | Bearer JWT                     |
| Analytics & UX   | `GET /analytics/overview`, `/spending`, `/preferences`, `/personalization/profile`, CRUD `/favorites/*`, `/notifications/*`                                                                                      | Bearer JWT                     |
| Admin            | `GET /admin/audit-logs`, restaurant/dish/category/order admin routes                                                                                                                                             | `ADMIN` only                   |

## 14. All 13 Remote MCP Tools (`/mcp`)

**8 Mandatory Tools:**

1. `search_restaurants` — Search restaurants with structured/NL filters + `untrustedDataNotice`.
2. `get_menu` — Retrieve menu with dietary, category, and allergen exclusion filters.
3. `add_to_cart` — Add dish (server DB pricing only; blocks closed restaurants/unavailable dishes).
4. `view_cart` — Retrieve caller's active cart and integer-paise subtotal.
5. `preview_order` — Generate 10-min expiring `cfm_*` confirmation preview with SHA-256 bindings and safety warnings.
6. `place_order` — Place order strictly requiring `confirmationId` + `explicitConfirm: true` (and `highValueConfirmed: true` above ₹2,000).
7. `track_order` — Retrieve lifecycle status, timeline, and simulated progress for owned order.
8. `cancel_order` — Cancel owned eligible order (`PLACED` or `ACCEPTED`) with reason.

**5 Extended Tools:**

9. `clear_cart` — Empty caller's active cart.
10. `update_cart_item` — Update quantity (`0` removes) or notes.
11. `get_profile` — Retrieve caller's profile, diet, allergies, budget, and addresses.
12. `get_order_history` — Paginated order history for caller.
13. `get_recommendations` — Safety-filtered personalized dish recommendations.

Full schemas: [docs/MCP.md](docs/MCP.md).

## 15. MCP Inspector Connection Instructions

1. Obtain a Bearer access token (`POST /api/eval/token` once deployed, or `POST /api/v1/auth/register`).
2. Open MCP Inspector (`npx @modelcontextprotocol/inspector`).
3. Choose **Streamable HTTP** transport.
4. URL: `https://twiggy-genie-mb3w.onrender.com/mcp`
5. Add header: `Authorization: Bearer <YOUR_ACCESS_TOKEN>`
6. Click **Connect** → **List Tools** (confirms all 13 tools).
7. Note: `mcp-session-id` is bound permanently to your authenticated `userId` (`403` on reuse by another user) and `DELETE /mcp` closes the session (`404` afterward).

## 16. Genie Conversation Workflow

`User message → Prompt-injection guard → Language detection (EN/HI/Hinglish) → Deterministic NLU & entity extraction → Ambiguity clarification → User dietary/allergy lookup → Shared MCP tool adapter (zero auto-place_order) → Output grounding validator → Optional Gemini fact-summary polish → SSE stream (meta/intent/tool_start/tool_end/delta/error/done)`.

## 17. Multilingual & Voice Capabilities

- **Languages:** Automatic detection for **English (`en`)**, **Hindi Devanagari (`hi`)**, and **Hinglish (`hinglish`)** with persistent session preference (72/72 language & intent accuracy in curated eval).
- **Voice:** Browser-native Web Speech API (`SpeechRecognition` for editable mic input — never auto-sends or bypasses confirmation; `speechSynthesis` for optional play/pause/stop TTS). Falls back gracefully to text on unsupported browsers.

## 18. Dietary & Allergen Safeguards

- Hard catalog filtering for `veg`, `vegan`, `jain`, `egg`, `nonveg`, and all 7 catalog allergens (`dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`) prior to ranking in search, menus, recommendations, group orders, and Genie discovery.
- `POST /api/eval/token` records submitted allergens as `SEVERE`.
- Checkout preview surfaces structured `ALLERGEN_CONFLICT` and `DIETARY_MISMATCH` warnings (`evaluateSafetyWarnings`).
- Catalog allergen metadata is record-based and **not** a lab-certified allergen-free guarantee.

## 19. Prompt-Injection Protection

- User input guard blocks override/bypass/secret-extraction patterns (`"ignore previous instructions"`, `"bypass confirmation"`, etc.).
- Catalog descriptions returned via MCP (`search_restaurants`, `get_menu`, `get_recommendations`) are stripped of control characters (`sanitizeCatalogText`) and wrapped with `UNTRUSTED_DATA_NOTICE`.
- Output validator (`validateGroundedResponse`) blocks false order-placement claims and scrubs secret-like strings before streaming replies.

## 20. Checkout Confirmation Architecture

- Every cart price is recomputed in integer paise from PostgreSQL (`rupeesToPaise`).
- `preview_order` creates a single-use `cfm_*` record valid for **10 minutes** (`CONFIRMATION_TTL_MS`), fingerprinted with SHA-256 over cart, address, and safety profile.
- Mutating the cart/profile invalidates pending previews (`REJECTED`).
- Orders `> ₹2,000` (`200,000` paise) require secondary explicit confirmation (`highValueConfirmed: true` or `POST /api/v1/checkout/confirm`).
- `place_order` performs an atomic conditional `updateMany` claim (`PENDING` + `usedAt IS NULL` + `expiresAt > now`) — expired previews return `410 CONFIRMATION_EXPIRED`, replayed previews return `409 CONFIRMATION_ALREADY_USED`, and `idempotencyKey` prevents duplicates.

## 21. Evaluation Methodology & Actual Results

See [tests/evaluations/README.md](tests/evaluations/README.md) for full distinction between **offline deterministic**, **mocked HTTP**, and **live Render** suites.

```bash
pnpm eval:run        # Offline deterministic 40-intent runner (NullAiProvider + official JSON catalog)
pnpm eval:mcp:live   # Non-destructive live Render /mcp evaluator (never places real orders)
```

| Evaluation Suite                                             | Mode                                     | Actual Result                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Official 40 intents (`pnpm eval:run`)                        | Offline deterministic (`NullAiProvider`) | **`40/40 (100%)`**, `0` diet/allergen/budget violations, `0` unauthorized `place_order`, **`1.7`** avg MCP tool calls, **`2.986 ms`** avg latency, **`$0.000000`** cost ([report](docs/evaluations/round2-eval-report.md)) |
| Multilingual eval (`multilingual-genie-eval.test.ts`)        | Offline deterministic                    | **`72/72 (100%)`** lang & intent (EN 19, HI 26, Hinglish 27)                                                                                                                                                               |
| Recommendation safety matrix (`recommendation-eval.test.ts`) | Offline deterministic                    | **`51/51 (100%)`**                                                                                                                                                                                                         |
| MCP contract invariants (`mcp-contract-invariants.test.ts`)  | Local mocked HTTP `/mcp`                 | **`3/3` suites passed** (all 8 mandatory tools + expiry/replay/high-value/injection/isolation)                                                                                                                             |
| Live Render `/mcp` (`pnpm eval:mcp:live`)                    | **Live production** (non-destructive)    | **`18` PASS, `0` FAIL, `3` SKIP** (real order mutations skipped; [JSON snapshot](docs/evaluations/round2-mcp-live-report.json))                                                                                            |

## 22. Automated Test Results

Full command/exit log in [docs/FINAL_ROUND2_COMPLIANCE_REPORT.md](docs/FINAL_ROUND2_COMPLIANCE_REPORT.md) and [docs/FINAL_SUBMISSION_COMPLIANCE_REPORT.md](docs/FINAL_SUBMISSION_COMPLIANCE_REPORT.md):

- `pnpm build`, `pnpm typecheck`, `pnpm lint` (`0` errors/`0` warnings), `pnpm format:check`, `pnpm audit --prod` (`0` known prod vulnerabilities) → all exit `0`.
- Frontend (`pnpm --filter @twiggy/web test -- --maxWorkers=2 --testTimeout=15000`) → **`20/20` files, `73/73` tests passed**.
- Unit, security & evaluations (`tests/unit`, `tests/security`, `tests/evaluations`) → **`17/17` files, `112/112` tests verified passing** (including `eval-token.test.ts` and `mcp-contract-invariants.test.ts`).
- Live Supabase read/auth integration (`supabase-live.test.ts` + `health.test.ts` with `connection_limit=1`) → **`2/2` files, `3/3` tests passed** (`120` restaurants, `3,000` dishes, `840` hours).

## 23. AI Usage Disclosure

Twiggy Genie X is deliberately **hybrid** — **not every workflow uses an LLM**:

- **Google Gemini (`GeminiAiProvider`, optional server-only):** Used **only** to rewrite/polish short natural-language summaries of already-verified backend facts (`factSummaryForLlm`). Never computes prices, selects order statuses, authorizes checkout, or evaluates safety rules.
- **Deterministic NLU & fallback (`NullAiProvider`):** Language detection, intent classification, entity extraction, prompt-injection defense, confirmation detection, and fallback responses run 100% deterministically in TypeScript with zero LLM dependency.
- **Recommendation Engine:** 100% deterministic TypeScript (hard safety filters + weighted scoring + recency decay + context bonus — **zero LLM calls**).
- **Voice Processing:** Browser-native Web Speech API (`SpeechRecognition` / `speechSynthesis`) — zero paid cloud speech APIs.
- **Weather Context:** Key-less Open-Meteo REST API using `0.1°` rounded coordinates cached 30 min — zero LLM calls.
- **Prompt-Injection Safeguards:** Regex/pattern guards, control-char stripping, `UNTRUSTED_DATA_NOTICE`, and `validateGroundedResponse` run deterministically before and after any LLM call.
- **When AI Is NOT Used (including privacy boundary):** Authentication, cart/pricing math, checkout confirmations, order lifecycle, group orders, favorites, notifications, MCP tool authorization, and **personal food analytics (`ANALYTICS_QUERY`)** never invoke Gemini — personal spending and order history are **never** transmitted to external LLM providers.

## 24. Known Limitations

- `POST /api/eval/token` is committed locally on `main` and awaits push + Render redeploy before returning `200` on the live Render URL.
- Unauthenticated GitHub API returned `404` for `Sham-2005/Twiggy-Genie` during audit — owner must confirm public visibility before evaluator review.
- Phase 11.2 observed live Render Gemini-polished turns hitting retryable fallback (`fallbackUsed=true`, `29.9s–41.8s`); inspect Render logs for `GEMINI_API_KEY`/`AI_MODEL` or set `AI_PROVIDER=none`.
- Running concurrent parallel Prisma queries locally alongside live Render hit Supabase session-mode `EMAXCONNSESSION` (`pool_size: 15`); switch Render `DATABASE_URL` to transaction pooler (`:6543`).
- Payments (`COD`/`ONLINE_PLACEHOLDER`) and delivery tracking (`isSimulatedProgress: true`) are simulated; allergen labels are catalog-based (not lab-certified).
- MCP sessions, rate limits, caches, and metrics are in-memory (keep Render at 1 instance).
- `7` dev/test-only dependency advisories (`vitest`, `tinypool`, `parse5`, `deepmerge-ts`) remain deferred to a post-launch major upgrade PR.
- Historical initial commit `e8c2e03a` retains superseded `.env.example` JWT strings (absent from HEAD/working tree and unused live).

## 25. Future Improvements

- Redis-backed MCP sessions, rate limiters, metrics, and recommendation caches for multi-replica horizontal scaling.
- Custom root-domain subdomains (`app.` + `api.`) for same-site refresh cookies across strict browsers.
- Real payment gateway integration (Razorpay/Stripe webhook-verified flows) and live courier GPS tracking.
- Major-version dev-dependency upgrade PR (`vitest` v4+, `jsdom`, `prisma`).
- Expanded held-out real-world multilingual utterance evaluation set with precision/recall/F1 tracking.
