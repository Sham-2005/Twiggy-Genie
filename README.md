# Twiggy Genie X

Production-oriented monorepo for **Twiggy Genie X** — an AI-powered food discovery and ordering platform with strict safety guardrails, a Remote MCP server (`/mcp`), multilingual voice-enabled Genie, group ordering, delivery visualization, food analytics, and production-grade observability.

> **Status:** Phases 1–10 implemented and verified locally + against Supabase PostgreSQL. Live public hosting deployment remains **pending** hosting credentials (ready-to-use `render.yaml` and `vercel.json` manifests included).

## 1. Problem Statement

Conventional food ordering apps rely on manual filter tweaking, while naive LLM chatbots risk hallucinating prices, fabricating order IDs, leaking user data, following prompt injections in restaurant descriptions, or placing unsafe/unconfirmed orders that violate dietary or allergy restrictions.

## 2. Solution

Twiggy Genie X separates **AI convenience** from **authoritative backend enforcement**:

- A **hybrid AI Genie** (deterministic rules + safety guardrails + optional Google Gemini polish) guides users in **English, Hindi, and Hinglish**, including browser-native voice input/output.
- A **Remote MCP server (`/mcp`, 13 typed tools)** reuses the exact same authenticated commerce services with zero duplicated business logic.
- **Hard backend guardrails** enforce integer-paise pricing, single-restaurant carts, dietary/allergen safety, availability windows (`Asia/Kolkata`), 10-minute SHA-256-bound confirmation previews, explicit confirmation, and secondary confirmation above ₹2,000.

## 3. Key Features

- **Food discovery & search:** 120 restaurants, 3,000 dishes, deterministic NL search, cuisine/city/rating/price/ETA filters, Haversine distance approximation.
- **Auth & account management:** `bcryptjs` (cost 12), HS256 JWT access tokens (memory-only), rotated `HttpOnly` refresh cookies with reuse detection, RBAC, password change, logout-all, anonymized account deletion.
- **Cart, checkout & orders:** Single-restaurant cart, coupons, integer-paise pricing breakdown, 10-min expiring confirmation preview, high-value (> ₹2,000) secondary confirm, idempotency keys, lifecycle tracking (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), cancellation (`PLACED`/`ACCEPTED`), simulated delivery map (Leaflet + OpenStreetMap).
- **Remote MCP server (`/mcp`):** Streamable HTTP (`@modelcontextprotocol/sdk@1.32.3`), 8 mandatory + 5 extra tools, per-user session binding, untrusted-data framing.
- **AI Genie:** Multi-turn SSE streaming, interactive commerce cards, English/Hindi/Hinglish detection, browser-native voice input & TTS, prompt-injection defense, grounded output validation.
- **Intelligent recommendations:** Hard dietary/allergen safety filters before scoring, recency decay, meal slot / season / optional key-less Open-Meteo weather context, `LOW`/`MEDIUM`/`HIGH` confidence.
- **Group ordering:** Invite codes, expiry, participant isolation, cross-participant allergy blocking, organizer-only checkout.
- **User food analytics:** `/analytics` dashboard with persisted spend (cancelled excluded), cuisine/restaurant distributions, and zero-external-LLM Genie `ANALYTICS_QUERY` grounding.
- **Notifications & favorites:** In-app notification center on order lifecycle transitions; saved dishes/restaurants synced with TanStack Query.
- **Observability & reliability:** Structured JSON logger with deep redaction, correlation IDs, bounded-cardinality `ADMIN`-only `/metrics`, `/health/live`, `/health/ready`, scoped rate limiters, bounded retry/timeout helpers, graceful shutdown, frontend `ErrorBoundary`, safe read retries, offline banner.

## 4. Architecture

See [FINAL_SYSTEM_ARCHITECTURE.md](docs/FINAL_SYSTEM_ARCHITECTURE.md) for Mermaid diagrams, security boundaries, and request flows.

## 5. Technology Stack

- **Monorepo:** `pnpm` workspaces, strict TypeScript (`5.8`)
- **Frontend (`apps/web`):** React 19, Vite 6, Tailwind CSS v4, React Router 7, Zustand, TanStack Query, React Hook Form + Zod, Framer Motion, Leaflet, Lucide React
- **Backend (`apps/api`):** Node.js 22+, Express 5, Zod, Helmet, CORS, `express-rate-limit`, `bcryptjs`, `jose`
- **Database (`database`):** Supabase PostgreSQL, Prisma ORM 6
- **AI & MCP:** `@modelcontextprotocol/sdk` (`1.32.3`), Google Gemini REST adapter (optional) + deterministic fallback
- **Quality:** ESLint (flat `strictTypeChecked`), Prettier, Vitest 3

## 6. Repository Structure

```text
twiggy-genie-x/
├── apps/
│   ├── web/                     # React 19 + Vite 6 frontend
│   └── api/                     # Express 5 REST API + /mcp mount + observability
├── packages/
│   ├── shared/                  # Shared DTOs, constants, Result helper
│   ├── ai-engine/               # Hybrid NLU, guardrails, EN/HI/Hinglish, Gemini/Null providers
│   ├── mcp-server/              # Remote MCP server (13 typed tools)
│   └── recommendation-engine/   # Safety-first hybrid & context-aware recommender
├── database/
│   ├── prisma/                  # schema.prisma + migrations 0001–0007
│   └── seed/                    # Idempotent seed + official twiggy_genie_v1 dataset
├── tests/
│   ├── unit/                    # Unit & observability/security tests
│   ├── integration/             # Live Supabase & API integration tests
│   ├── security/                # Baseline security hardening tests
│   └── evaluations/             # Official 40, multilingual 72, rec 51, context evals
├── docs/                        # Complete architecture, API, MCP, security & evaluation docs
├── render.yaml                  # Backend + MCP deployment template
├── vercel.json                  # Frontend SPA deployment template
└── .env.example                 # Secret-free environment variable template
```

## 7. Installation

```bash
pnpm install
```

## 8. Environment Setup

Copy `.env.example` to `.env` and populate local values (never commit `.env`). See [PRODUCTION_ENVIRONMENT.md](docs/PRODUCTION_ENVIRONMENT.md) for every variable name, purpose, and JWT secret generation command.

## 9. Database Setup

```bash
pnpm db:generate
pnpm db:validate
pnpm db:migrate:status
```

Apply pending migrations in production with `pnpm db:migrate:deploy` (never reset Supabase production data).

## 10. Seed Instructions

```bash
pnpm db:seed
```

Imports the verbatim official dataset (`120` restaurants `R001`–`R120`, `3,000` dishes `D0001`–`D3000`) idempotently without duplicating records.

## 11. Local Development

```bash
pnpm build:packages
pnpm dev
```

- Frontend: `http://localhost:5173`
- API health/readiness: `http://localhost:4000/health/ready`
- Remote MCP endpoint: `http://localhost:4000/mcp`

## 12. Build & Testing

```bash
pnpm format:check
pnpm build
pnpm typecheck
pnpm lint
pnpm --filter @twiggy/web test -- --maxWorkers=2 --testTimeout=15000
pnpm exec vitest run tests/unit tests/security tests/evaluations
```

Live Supabase integration tests (`tests/integration/*-live.test.ts`) run automatically when `DATABASE_URL` and `JWT_*` secrets are loaded in the shell environment (use `--fileParallelism=false --testTimeout=120000` against remote poolers).

## 13. MCP Connection Instructions

Connect MCP Inspector or any Streamable HTTP client to `<api-base>/mcp` with header `Authorization: Bearer <JWT_ACCESS_TOKEN>`. Full tool schemas and examples: [MCP.md](docs/MCP.md).

## 14. API Documentation

Full REST API reference: [API.md](docs/API.md).

## 15. Deployment

- **Backend + MCP:** Deploy using [render.yaml](render.yaml) (health check: `/health/ready`).
- **Frontend:** Deploy using [vercel.json](vercel.json) (set `VITE_API_BASE_URL` to `https://<api-domain>/api/v1`).
- **Checklist & env guide:** [PRODUCTION_ENVIRONMENT.md](docs/PRODUCTION_ENVIRONMENT.md), [FINAL_SUBMISSION_CHECKLIST.md](docs/FINAL_SUBMISSION_CHECKLIST.md).

## 16. Security & Guardrails

See [SECURITY.md](docs/SECURITY.md), [CHALLENGE_REQUIREMENT_TRACEABILITY.md](docs/CHALLENGE_REQUIREMENT_TRACEABILITY.md), and [OBSERVABILITY_AND_RELIABILITY.md](docs/OBSERVABILITY_AND_RELIABILITY.md).

## 17. Additional Documentation

- [Final Evaluation Report](docs/FINAL_EVALUATION_REPORT.md)
- [Challenge Requirement Traceability](docs/CHALLENGE_REQUIREMENT_TRACEABILITY.md)
- [Final System Architecture](docs/FINAL_SYSTEM_ARCHITECTURE.md)
- [Observability & Reliability](docs/OBSERVABILITY_AND_RELIABILITY.md)
- [Analytics & Personalization](docs/ANALYTICS_AND_PERSONALIZATION.md)
- [Demo Script](docs/DEMO_SCRIPT.md)
- [Submission Checklist](docs/FINAL_SUBMISSION_CHECKLIST.md)

## 18. Limitations

- Live public hosting and demo video remain pending external account credentials.
- Payment processing is stubbed (`COD` / `ONLINE_PLACEHOLDER`); no real card/UPI collection.
- Delivery tracking and ETA use Haversine distance and simulated progress (no live GPS/traffic).
- Catalog allergen labels are record-based, not lab-certified allergen-free guarantees.
- Rate limits, metrics, recommendation/analytics caches, and MCP sessions are in-memory (single-instance); multi-replica scaling requires Redis.
- Voice input/output relies on browser Web Speech API support.
- No dedicated unauthenticated evaluation-token endpoint; evaluators use standard `POST /api/v1/auth/register` or `/login`.
- Dependency audit flags 2 high prod advisories (`zod` v3→v4 major, transitive `effect`) and 7 dev-only advisories (`vitest`/`tinypool`/`parse5`/`deepmerge-ts`) slated for a dedicated compatibility-tested upgrade PR.
