# Security — Twiggy Genie X

## 1. Phase 1 & Phase 2 Implemented Controls

- **Password hashing:** `bcryptjs` with cost factor `12` and per-password random salt (`apps/api/src/security/password.ts`). Plaintext passwords are never stored, returned, or logged.
- **JWT authentication:** HS256 access and refresh tokens signed via `jose` (`apps/api/src/security/jwt.ts`) with separate `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` (minimum 32 characters, enforced distinct). Strict verification of `alg`, `iss`, `aud`, `exp`, `sub`, `role`, and `typ` prevents cross-type token confusion.
- **Refresh token rotation & revocation:** Raw refresh tokens are never stored in PostgreSQL; only SHA-256 digests are persisted in `refresh_tokens`. Tokens rotate on every `/auth/refresh` call, and reuse of a revoked token invalidates all active sessions for that user. Cookies are set `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, and `Secure` in production.
- **Role-based authorization (RBAC):** `requireAuth` derives identity exclusively from verified JWTs (never from client-supplied `userId`). `requireRole(...roles)` guards privileged routes (e.g. `GET /api/v1/admin/audit-logs` requires `ADMIN`). Public registration always enforces `CUSTOMER` and rejects extra fields via Zod `.strict()`.
- **Per-user data isolation:** Every profile, dietary preference, allergy, and address operation scopes queries by `req.auth.userId` inside Prisma repositories. Foreign address IDs return `404 NOT_FOUND` to avoid leaking resource existence.
- **Input validation:** All request bodies, query params, and UUID route parameters are validated with strict Zod schemas.
- **Rate limiting:** `express-rate-limit` protects `/api/v1` (120 req/min/IP) and applies a stricter limiter to `/api/v1/auth` (20 req/15 min/IP), returning structured `429 TOO_MANY_REQUESTS` envelopes.
- **HTTP & payload hardening:** `helmet()` enabled, `X-Powered-By` disabled, explicit `CORS_ORIGIN` allow-list, and `1mb` JSON body limit.
- **Safe database & error handling:** All database access uses parameterized Prisma ORM queries. Prisma errors (`P2002`, `P2025`, `P2003`), Zod errors, and unexpected exceptions return sanitized `ApiResponse` envelopes with no stack traces, SQL, or credentials.
- **Audit logging:** Auth and profile mutations record sanitized entries in `audit_logs` without passwords, tokens, or secrets.
- **No hardcoded secrets:** Credentials live only in the gitignored root `.env` file. `.env.example` contains placeholders/empty fields only.
- **Order confirmation & pricing integrity (Phase 4):** All monetary calculations run in integer paise using live database dish prices (never frontend prices). Checkout previews generate single-use `confirmationId` tokens (10-minute TTL) bound via SHA-256 fingerprints to user ID, cart items/prices, delivery address, and dietary/allergy profile. Atomic conditional updates prevent concurrent replay attacks, `Idempotency-Key` prevents duplicate orders, and orders exceeding ₹2,000 require an additional explicit confirmation. Payment records never store card numbers or CVVs.
- **Remote MCP server security (Phase 5):** Every `/mcp` request requires a valid Bearer JWT. Sessions are bound to `req.auth.userId` (cross-user `mcp-session-id` returns `403`). No tool accepts `userId` or client prices. `place_order` cannot bypass Phase 4 confirmation rules. External catalog text is sanitized and framed with `untrustedDataNotice`. Logs anonymize user references (`usr_<sha256-prefix>`) and never emit tokens, passwords, or DB URLs.
- **Genie AI Engine security (Phase 6):** Gemini API keys travel strictly via the `x-goog-api-key` header (never URLs, frontend bundles, or logs). Deterministic guardrails block prompt-injection, secret exfiltration, dietary/allergen bypass, and cross-user requests before reaching the LLM. Ambiguous replies never authorize orders. Output validation blocks false `"order placed"` claims and redacts secret patterns. Conversation history is strictly isolated per `userId`.
- **Recommendation Engine security (Phase 7):** Hard availability, dietary, and catalog allergen filters execute before scoring — high scores never override allergies. Profile allergies cannot be removed by request query parameters. Missing allergen data is rejected when a user has saved allergies. Caches are partitioned strictly per `userId` and invalidated on profile/allergy/feedback mutations. Restaurant/dish text is sanitized and tagged with `untrustedDataNotice`.

## 2. Frontend Exposure Rules

- Only `VITE_*`-prefixed environment variables are exposed to client code by Vite.
- Never place database URLs, JWT secrets, session secrets, or AI provider API keys in `VITE_*` variables.

## 3. Planned Security Controls (Phase 3+)

- Prompt-injection defense for untrusted catalog text (e.g. restaurant descriptions)
- MCP tool allow-lists, strict input/output schemas, and least-privilege execution
- Mandatory explicit user confirmation before order placement
- Dependency vulnerability auditing (`pnpm audit`) in CI
