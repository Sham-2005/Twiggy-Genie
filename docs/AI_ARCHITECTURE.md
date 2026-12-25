# AI Architecture — Twiggy Genie X (Phase 6)

## 1. Overview

Twiggy Genie X uses a **Hybrid AI Agent** (`packages/ai-engine`, `@twiggy/ai-engine`) combining:

1. **Deterministic Rules & Safety Layer** — handles prompt-injection refusal, intent classification, entity extraction, ambiguity detection, explicit confirmation verification, dietary/allergen safety enforcement, and transactional routing.
2. **Provider-Independent LLM Layer** — initial adapter for **Google Gemini REST API** (`GeminiAiProvider`), designed behind the `AiProvider` interface to support future providers such as **Groq** (`createAiProvider`).

The LLM **never** overrides deterministic security rules, never fabricates prices/IDs/order statuses, and degrades gracefully to the deterministic engine if the provider is unavailable, times out, or hits rate limits.

## 2. Ordering Flow

```text
USER REQUEST
  -> Prompt-Injection Guard (blocks override, extraction, secret leaks, cross-user attempts)
  -> Deterministic Intent Classifier & Entity Extractor (Zod schemas)
  -> Ambiguity Check (asks clarifying question when needed)
  -> User Safety Profile Lookup (dietary prefs + allergies from PostgreSQL)
  -> MCP Tool Adapter (reuses all 13 tools / existing commerce, cart, order services)
  -> Output Grounding Validator (blocks false order-placed claims + redacts secrets)
  -> Optional Gemini Response Polishing (fact-grounded only; fallback on error)
  -> SSE Stream Events (meta, intent, tool_start, tool_end, delta, error, done)
```

## 3. Provider Configuration

Configured via root `.env` (never exposed to frontend):

- `AI_PROVIDER` (`gemini`, `groq`, or `none`)
- `AI_MODEL` (e.g. `gemini-2.0-flash`)
- `GEMINI_API_KEY` (sent via `x-goog-api-key` header — never query string or logs)
- `AI_TIMEOUT_MS` (default `12000`)
- `AI_MAX_RETRIES` (default `2`, exponential backoff for `429` / `5xx` / network errors)
- `AI_INPUT_COST_PER_1M_USD` / `AI_OUTPUT_COST_PER_1M_USD` (optional cost estimation)

## 4. Conversation Persistence & Isolation

Conversations and messages persist in existing PostgreSQL `conversations` and `messages` tables (`apps/api/src/services/genie.service.ts`). Every read, chat turn, and delete scopes strictly by `req.auth.userId`. Multi-turn context (`currentRestaurantId`, `lastDishIds`, `lastOrderId`, `pendingAction`) is stored in sanitized assistant message metadata.

## 5. Observability

Every turn logs a structured JSON event (`genie_turn_completed`) with `requestId`, `conversationId`, anonymized `userRef`, `provider`, `model`, `intent`, `toolCalls`, `totalLatencyMs`, token `usage`, `estimatedCostUsd`, `fallbackUsed`, and `success`. API keys, JWTs, passwords, and PII are never logged.
