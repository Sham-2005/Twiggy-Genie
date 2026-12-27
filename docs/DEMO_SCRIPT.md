# Demo Script (5–7 Minutes) — Twiggy Genie X

> **Prerequisites:** Backend running on `:4000` (with Supabase `.env` configured), frontend running on `:5173`, optional Gemini API key enabled (deterministic fallback works even without it). Use a **dedicated test account** — never real customer data.

## 0:00 – 0:45 | 1. Registration & Onboarding

- Open the app and register a fresh customer account.
- Walk briefly through onboarding: pick **Vegetarian** dietary preference, add **Peanut** allergy, set preferred city (**Bengaluru**), and save a delivery address.
- Highlight: Access token lives in memory only; refresh token stays in an `HttpOnly` cookie.

## 0:45 – 1:30 | 2. Food Discovery & Hard Safety Filters

- Open **Home** (`/`) to show personalized recommendations, context-aware sections (meal slot / weather / season), and dietary indicators.
- Open **Discover** (`/discover`) and run a natural-language search (`"South Indian food under ₹250"`).
- Note that saved allergy exclusions cannot be weakened by frontend filters, and every dish displays the catalog allergen disclaimer.

## 1:30 – 2:30 | 3. AI Genie Conversation & Multilingual Support

- Navigate to **AI Genie** (`/genie`).
- Send an English prompt: `"order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"`. Show live SSE streaming, intent badge, visible tool activity, and rich interactive commerce cards.
- Send a **Hinglish** prompt (`"Mere aas paas veg restaurants dikhao"`) or **Hindi** prompt (`"दो पिज्जा कार्ट में डालो"`) — point out automatic language detection and optional **Voice Genie** mic/playback controls (where browser-supported).

## 2:30 – 3:15 | 4. Remote MCP Inspection

- Briefly show `/mcp` tool discovery (`13` typed tools over Streamable HTTP: 8 mandatory + 5 extra) using MCP Inspector or a Bearer-authenticated request.
- Call out: no `userId` or client prices are accepted; cross-user session IDs return `403`.

## 3:15 – 4:15 | 5. Cart, Checkout Preview & Explicit Confirmation

- Add a dish from a Genie card (or restaurant menu) into the cart (`/cart`). Mention single-restaurant conflict protection (`replaceCart: true`).
- Go to `/checkout`, select the saved address, click **Review Order** to generate the server-issued `confirmationId` (10-minute expiry, integer-paise pricing breakdown, dietary/allergy check).
- Highlight the **> ₹2,000 high-value secondary confirmation** rule, then explicitly click **Confirm and Place Order** (with `Idempotency-Key`).

## 4:15 – 4:50 | 6. Order Tracking & Cancellation Safeguards

- Open `/orders/:orderId` showing status progression (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`), status history timestamps, and the Leaflet delivery visualization (explicitly labeled **simulated progress**).
- Mention cancellation works only in `PLACED` / `ACCEPTED` with a required reason.

## 4:50 – 5:45 | 7. Group Ordering (Cross-Participant Safety)

- Open `/groups`, create a group order, copy the invite code/link.
- Explain how participants join, add their own items, and are blocked if **any** participant's allergy conflicts with an item; only the organizer can preview and place the final group order.

## 5:45 – 6:30 | 8. User Food Analytics & Operational Readiness

- Open `/analytics` to show real persisted spend (excluding cancelled orders), cuisine distribution, and deterministic confidence (`LOW`/`MEDIUM`/`HIGH`).
- Ask Genie `"How much did I spend this month?"` — note analytics answers stay grounded locally and are never sent to external LLMs.
- Optionally show `GET /health/ready` (`200 OK`) and mention `ADMIN`-only `/metrics`.
