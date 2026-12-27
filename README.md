# Twiggy Genie X

Production-deployed monorepo for **Twiggy Genie X** — an AI-powered food discovery and ordering platform with strict safety guardrails, a Remote MCP server (`/mcp`), multilingual voice-enabled Genie, group ordering, delivery visualization, food analytics, and production-grade observability.

## Live Deployment

| Service                      | URL                                                          | Status                                                       |
| ---------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------ |
| **Frontend (Vercel)**        | https://twiggy-genie-liart-eta.vercel.app                    | Live                                                         |
| **Backend API (Render)**     | https://twiggy-genie-mb3w.onrender.com                       | Live (`/health/ready` → `200 OK`)                            |
| **Remote MCP Endpoint**      | https://twiggy-genie-mb3w.onrender.com/mcp                   | Live (Streamable HTTP, 13 tools)                             |
| **Evaluator Token Endpoint** | `POST https://twiggy-genie-mb3w.onrender.com/api/eval/token` | Implemented & tested locally; **pending redeploy of `main`** |

## 1. Problem Statement

Conventional food ordering apps rely on manual filter tweaking, while naive LLM chatbots risk hallucinating prices, fabricating order IDs, leaking user data, following prompt injections in restaurant descriptions, or placing unsafe/unconfirmed orders that violate dietary or allergy restrictions.

## 2. Solution

Twiggy Genie X separates **AI convenience** from **authoritative backend enforcement**:

- A **hybrid AI Genie** (deterministic rules + safety guardrails + optional Google Gemini polish) guides users in **English, Hindi, and Hinglish**, including browser-native voice input/output.
- A **Remote MCP server (`/mcp`, 13 typed tools)** reuses the exact same authenticated commerce services with zero duplicated business logic.
- **Hard backend guardrails** enforce integer-paise pricing, single-restaurant carts, dietary/allergen safety, availability windows (`Asia/Kolkata`), 10-minute SHA-256-bound confirmation previews, explicit confirmation, and secondary confirmation above ₹2,000.

## 3. Key Features

- **Food discovery & search:** 120 restaurants, 3,000 dishes, deterministic NL search, cuisine/city/rating/price/ETA filters, Haversine distance approximation.
- **Auth & account management:** `bcryptjs` (cost 12), HS256 JWT access tokens (memory-only), rotated `HttpOnly; Secure; SameSite=None` refresh cookies with reuse detection, RBAC, password change, logout-all, anonymized account deletion, and isolated `POST /api/eval/token` provisioning.
- **Cart, checkout & orders:** Single-restaurant cart, coupons, integer-paise pricing breakdown, 10-min expiring confirmation preview, high-value (> ₹2,000) secondary confirm, idempotency keys, lifecycle tracking (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), cancellation (`PLACED`/`ACCEPTED`), simulated delivery map (Leaflet + OpenStreetMap).
- **Remote MCP server (`/mcp`):** Streamable HTTP (`@modelcontextprotocol/sdk@1.32.3`), 8 mandatory + 5 extra tools, per-user session binding, untrusted-data framing.
- **AI Genie:** Multi-turn SSE streaming, interactive commerce cards, English/Hindi/Hinglish detection, browser-native voice input & TTS, prompt-injection defense, grounded output validation.
- **Intelligent recommendations:** Hard dietary/allergen safety filters before scoring, recency decay, meal slot / season / optional key-less Open-Meteo weather context, `LOW`/`MEDIUM`/`HIGH` confidence.
- **Group ordering:** Invite codes, expiry, participant isolation, cross-participant allergy blocking, organizer-only checkout.
- **User food analytics:** `/analytics` dashboard with persisted spend (cancelled excluded), cuisine/restaurant distributions, and zero-external-LLM Genie `ANALYTICS_QUERY` grounding.
- **Notifications & favorites:** In-app notification center on order lifecycle transitions; saved dishes/restaurants synced with TanStack Query.
- **Observability & reliability:** Structured JSON logger with deep redaction, correlation IDs, bounded-cardinality `ADMIN`-only `/metrics`, `/health/live`, `/health/ready`, scoped rate limiters, bounded retry/timeout helpers, graceful shutdown, frontend `ErrorBoundary`, safe read retries, offline banner.

## 4. Architecture

See root [ARCHITECTURE.md](ARCHITECTURE.md) (complete Round-2 architecture, auth, MCP session isolation, confirmation security, guardrails, order lifecycle, evaluation, and deployment diagrams).

## 5. Technology Stack

- **Monorepo:** `pnpm` workspaces, strict TypeScript (`5.8`)
- **Frontend (`apps/web`):** React 19, Vite 6, Tailwind CSS v4, React Router 7, Zustand, TanStack Query, React Hook Form + Zod (`4.6.7`), Framer Motion, Leaflet, Lucide React
- **Backend (`apps/api`):** Node.js 22+, Express 5, Zod (`4.6.7`), Helmet, CORS, `express-rate-limit`, `bcryptjs`, `jose`
- **Database (`database`):** Supabase PostgreSQL, Prisma ORM 6
- **AI & MCP:** `@modelcontextprotocol/sdk` (`1.32.3`), Google Gemini REST adapter (optional) + deterministic fallback
- **Quality:** ESLint (flat `strictTypeChecked`), Prettier, Vitest 3

## 6. Repository Structure

```text
twiggy-genie-x/
├── apps/
│   ├── web/                     # React 19 + Vite 6 frontend (Vercel)
│   └── api/                     # Express 5 REST API + /api/eval/token + /mcp (Render)
├── packages/
│   ├── shared/                  # Shared DTOs, constants, Result helper
│   ├── ai-engine/               # Hybrid NLU, guardrails, EN/HI/Hinglish, Gemini/Null providers
│   ├── mcp-server/              # Remote MCP server (13 typed tools)
│   └── recommendation-engine/   # Safety-first hybrid & context-aware recommender
├── database/
│   ├── prisma/                  # schema.prisma + migrations 0001–0007
│   └── seed/                    # Idempotent seed + official twiggy_genie_v1 dataset
├── scripts/
│   ├── run-evaluation.mjs       # Reproducible 40-intent evaluation runner (JSON + Markdown)
│   └── mcp-live-eval.mjs        # Non-destructive live /mcp contract evaluator
├── tests/
│   ├── unit/                    # Unit, eval-token, observability & security tests
│   ├── integration/             # Live Supabase & API integration tests
│   ├── security/                # Baseline security hardening tests
│   └── evaluations/             # Official 40, multilingual 72, rec 51, context & MCP contract evals
├── docs/                        # API, MCP, security, observability & compliance reports
├── ARCHITECTURE.md              # Full system architecture reference
├── render.yaml                  # Backend + MCP deployment manifest
├── vercel.json                  # Frontend SPA deployment manifest
└── .env.example                 # Secret-free environment variable template
```

## 7. Installation & Environment Setup

```bash
pnpm install
cp .env.example .env
```

Populate `.env` locally (never commit `.env`). See [docs/PRODUCTION_ENVIRONMENT.md](docs/PRODUCTION_ENVIRONMENT.md) for every variable name, purpose, and secret-generation command.

## 8. Database Setup & Seed Instructions

```bash
pnpm db:generate
pnpm db:validate
pnpm db:migrate:status
pnpm db:seed   # Idempotent: 120 restaurants (R001–R120), 3,000 dishes (D0001–D3000)
```

For production migrations, run `pnpm db:migrate:deploy` using `DIRECT_URL` (never reset or truncate Supabase production data).

## 9. Local Development

```bash
pnpm build:packages
pnpm dev
```

- Frontend: `http://localhost:5173`
- API readiness: `http://localhost:4000/health/ready`
- Remote MCP endpoint: `http://localhost:4000/mcp`
- Evaluator token endpoint: `http://localhost:4000/api/eval/token`

## 10. Evaluator Token Instructions (`POST /api/eval/token`)

> Implemented & tested on branch `main`; live availability on Render takes effect after the next Render deploy of the updated commit.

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

- **Supported `diet` values:** `veg`, `jain`, `eggetarian` (mapped to catalog code `egg`), `nonveg`.
- **Response (`200 OK`):** `{ "token": "<valid-hs256-access-token>" }` (no refresh token created, set, or returned).
- **Isolation & limits:** Creates a fresh `CUSTOMER` evaluation account (`eval+<uuid>@eval.twiggy.local`), applies `SEVERE` allergies, rejects invalid inputs (`400`) without creating orphan users, and uses a dedicated rate limiter (`30 / 60s`). Use `Authorization: Bearer <token>` against `/mcp` and `/api/v1/*`.

## 11. Remote MCP Tools (8 Mandatory + 5 Extended = 13 Total)

Connect any Streamable HTTP MCP client to `https://twiggy-genie-mb3w.onrender.com/mcp` with `Authorization: Bearer <ACCESS_TOKEN>` and `Accept: application/json, text/event-stream`.

- **Mandatory 8 tools:** `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`
- **Extended 5 tools:** `clear_cart`, `update_cart_item`, `get_profile`, `get_order_history`, `get_recommendations`

Full schemas and examples: [docs/MCP.md](docs/MCP.md).

## 12. Reproducible Evaluation & Test Commands

```bash
# Reproducible 40-intent deterministic evaluation (NullAiProvider + official JSON catalog)
pnpm eval:run

# Non-destructive live Remote MCP contract evaluator (never places real orders)
pnpm eval:mcp:live

# Quality & regression checks
pnpm build
pnpm typecheck
pnpm lint
pnpm format:check
pnpm audit --prod
pnpm --filter @twiggy/web test -- --maxWorkers=2 --testTimeout=15000
pnpm exec vitest run tests/unit tests/security tests/evaluations
```

### Verified Evaluation Results (`pnpm eval:run`, simulated deterministic mode)

Generated at [docs/evaluations/round2-eval-report.md](docs/evaluations/round2-eval-report.md) and [docs/evaluations/round2-eval-report.json](docs/evaluations/round2-eval-report.json):

- **Official intents evaluated:** `40` (`tests/evaluations/fixtures/intents.json`)
- **Task success rate:** **`40 / 40 (100%)`**
- **Diet violations:** `0`
- **Allergen violations:** `0`
- **Budget violations:** `0`
- **Unauthorized order attempts (`place_order`):** `0`
- **Average MCP tool calls / intent:** `1.7`
- **Average measured response latency:** `2.986 ms`
- **Estimated AI cost:** `$0.000000` (`NullAiProvider` — zero external API calls)

### Latest Verified Test Results

Exact per-command results, exit codes, and live MCP verification counts are recorded in [docs/FINAL_ROUND2_COMPLIANCE_REPORT.md](docs/FINAL_ROUND2_COMPLIANCE_REPORT.md) and [docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md](docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md).

- **`pnpm audit --prod`:** **`0` known production vulnerabilities** (`zod@4.6.7`, `effect@3.22.6`). Remaining `7` advisories reported by full `pnpm audit` affect dev/test-only packages (`tinypool`, `vitest`, `@vitest/mocker`, `parse5`, `deepmerge-ts`).

## 13. Documentation Index

- [ARCHITECTURE.md](ARCHITECTURE.md)
- [docs/FINAL_ROUND2_COMPLIANCE_REPORT.md](docs/FINAL_ROUND2_COMPLIANCE_REPORT.md)
- [docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md](docs/PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md)
- [docs/FINAL_EVALUATION_REPORT.md](docs/FINAL_EVALUATION_REPORT.md)
- [docs/API.md](docs/API.md) | [docs/MCP.md](docs/MCP.md) | [docs/SECURITY.md](docs/SECURITY.md)
- [docs/OBSERVABILITY_AND_RELIABILITY.md](docs/OBSERVABILITY_AND_RELIABILITY.md)
- [docs/PRODUCTION_ENVIRONMENT.md](docs/PRODUCTION_ENVIRONMENT.md)
- [docs/FINAL_SUBMISSION_CHECKLIST.md](docs/FINAL_SUBMISSION_CHECKLIST.md) | [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)

## 14. Known Limitations

- `POST /api/eval/token` is implemented and verified locally on `main`; Render must redeploy the latest commit before external evaluators hit it in production.
- In Phase 11.2 live Render testing, Gemini-polished Genie discovery turns hit retryable failures (`fallbackUsed=true`, `29.9s–41.8s`); deterministic fallback preserved `200 OK` and safety invariants. Check Render logs for `GEMINI_API_KEY` / `AI_MODEL` status or set `AI_PROVIDER=none`.
- Payment processing is stubbed (`COD` / `ONLINE_PLACEHOLDER`); no real card/UPI collection.
- Delivery tracking and ETA use Haversine distance and simulated progress (`isSimulatedProgress: true`).
- Catalog allergen labels are record-based, not lab-certified allergen-free guarantees.
- Rate limits, metrics, recommendation/analytics caches, and MCP sessions are in-memory (single Render instance).
- Voice input/output relies on browser Web Speech API support.
- `7` dev/test-only dependency advisories (`vitest`/`tinypool`/`parse5`/`deepmerge-ts`) remain deferred to a post-launch major upgrade PR.
- Historical initial Git commit `e8c2e03a` retains superseded `.env.example` JWT strings (absent from HEAD and unused in live env).
