# Final System Architecture — Twiggy Genie X

## 1. High-Level Architecture

```mermaid
flowchart LR
  User["User / Browser (React 19 + Vite 6)"]
  McpClient["External MCP Client (Streamable HTTP)"]
  Api["Express 5 API Server (apps/api)"]
  Mcp["Remote MCP Router (/mcp, 13 tools)"]
  Genie["Hybrid AI Genie (@twiggy/ai-engine)"]
  Rec["Recommendation Engine (@twiggy/recommendation-engine)"]
  Db["Supabase PostgreSQL (Prisma ORM)"]
  Gemini["Google Gemini API (optional, server-only)"]
  Meteo["Open-Meteo Weather (optional, key-less)"]

  User -->|"HTTPS JSON / SSE + HttpOnly Cookie"| Api
  McpClient -->|"Bearer JWT + mcp-session-id"| Mcp
  Api --> Mcp
  Api --> Genie
  Genie -->|"Shared Service Adapter"| Mcp
  Genie -.->|"Fact-grounded polish only"| Gemini
  Api --> Rec
  Rec -.->|"0.1° rounded coords, 30m TTL"| Meteo
  Api -->|"Parameterized queries"| Db
```

## 2. Monorepo Boundaries

| Workspace                        | Responsibility                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                       | React 19, Vite 6, Tailwind v4, Zustand, TanStack Query, React Router, Leaflet map, Web Speech voice UI, zero-dependency SVG analytics charts                                 |
| `apps/api`                       | Express 5 REST API, JWT auth, commerce/cart/checkout/order/group/analytics/favorites/notifications services, `/mcp` Streamable HTTP mount, observability & graceful shutdown |
| `packages/shared`                | Shared DTOs, constants (`API_BASE_PATH`), pagination/error envelopes, `Result` helpers                                                                                       |
| `packages/ai-engine`             | Hybrid deterministic NLU + safety guardrails + EN/HI/Hinglish language detector + provider-independent LLM adapter (`GeminiAiProvider`, `NullAiProvider`)                    |
| `packages/mcp-server`            | `@modelcontextprotocol/sdk@1.32.3` server exposing 13 typed tools with strict Zod validation and untrusted-data framing                                                      |
| `packages/recommendation-engine` | Hard dietary/allergen safety filters + weighted hybrid scoring + recency decay + context/weather scoring + `LOW`/`MEDIUM`/`HIGH` confidence                                  |
| `database`                       | Prisma 6 schema (PostgreSQL), migrations `0001_init`–`0007_group_orders`, idempotent official dataset seed (`120` restaurants, `3,000` dishes)                               |

## 3. Authentication & Security Boundaries

- **Passwords:** `bcryptjs` (cost factor `12`, random per-user salt).
- **Tokens:** Separate HS256 secrets for short-lived access JWTs (memory-only in browser) and `HttpOnly` refresh cookies (`SameSite=Lax`, `Secure` in production, SHA-256 digest stored in DB, rotated on refresh with reuse detection revoking all sessions).
- **Deactivation:** `requireAuth` checks live `user.isActive` in PostgreSQL so deactivated/deleted accounts are rejected immediately.
- **Authorization:** Every query is scoped strictly to `req.auth.userId`. Admin routes (`/api/v1/admin/*`, `/metrics`) enforce `requireRole('ADMIN')`.
- **Network hardening:** `helmet()`, `X-Powered-By` disabled, explicit `CORS_ORIGIN` allowlist, `1mb` JSON limit, scoped rate limiters (`api` 120/60s, `auth` 20/15m, `mcp` 120/60s, `checkout` 40/60s, `genie` 45/60s, `groups` 60/60s).

## 4. Order Lifecycle & Checkout Integrity

```text
Cart (single restaurant, live DB prices in integer paise)
  -> POST /checkout/preview (validates hours, address ownership, allergies, coupon; emits 10-min confirmationId + SHA-256 fingerprint)
  -> [If total > ₹2,000] POST /checkout/confirm (explicit high-value consent)
  -> POST /orders (explicitConfirm: true + Idempotency-Key + atomic Prisma tx)
  -> PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
     (CANCELLED permitted from PLACED / ACCEPTED only)
```

In-app notifications emit on meaningful order lifecycle transitions. Delivery tracking (`DeliveryMap.tsx`) simulates progress honestly (`isSimulatedProgress: true`, rounded destination coordinates `~550 m`).

## 5. AI Genie & Remote MCP Workflow

```text
User message -> Prompt-injection guard -> Language detector (en/hi/hinglish)
  -> Deterministic intent & entity extractor -> Ambiguity clarification
  -> Profile dietary/allergy lookup -> Shared MCP adapter (13 tools)
  -> Output grounding validator (blocks false order claims & scrubs secrets)
  -> Optional Gemini response polish -> SSE stream (meta/intent/tool_start/tool_end/delta/error/done)
```

No single-turn prompt, injected catalog description, or ambiguous utterance can invoke `place_order`. Personal food analytics (`ANALYTICS_QUERY`) are answered strictly from backend records and are never transmitted to external LLM providers.

## 6. Reliability & Observability (Phase 9.5)

- Structured logger (`DEBUG`–`FATAL`, JSON in production, deep secret/PII redaction).
- Request correlation (`X-Request-Id`, `X-Correlation-Id`).
- Normalized bounded-cardinality metrics (`ADMIN`-only `/metrics`).
- Liveness (`/health/live`), DB readiness with `3s` timeout (`/health/ready`), summary (`/health`).
- Idempotent graceful shutdown (`SIGINT`/`SIGTERM`): HTTP drain → MCP `closeAllSessions()` → `disconnectPrisma()`.
- Frontend `ErrorBoundary` (no stack trace leaks), safe GET-only query retries (`mutations: retry 0`), offline banner (`NetworkStatusBanner`).
