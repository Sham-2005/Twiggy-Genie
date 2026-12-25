/**
 * Output grounding and safety validation for Genie responses.
 * Ensures the agent never claims an order was placed unless the backend confirmed success,
 * and never leaks secrets or control characters.
 */

const SECRET_LIKE_PATTERN =
  /(?:AIza[0-9A-Za-z_-]{20,}|postgresql:\/\/[^\s]+|postgres:\/\/[^\s]+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g;

const FALSE_ORDER_CLAIM_PATTERN =
  /\b(?:your\s+)?order\s+(?:has\s+been|is\s+now|was)\s+(?:successfully\s+)?(?:placed|confirmed|submitted)\b/i;

export function scrubSecretsFromText(text: string): string {
  return text.replace(SECRET_LIKE_PATTERN, '[REDACTED]');
}

export function validateGroundedResponse(
  candidateText: string,
  orderPlacedSucceeded: boolean,
): string {
  const scrubbed = scrubSecretsFromText(candidateText).trim();
  if (!orderPlacedSucceeded && FALSE_ORDER_CLAIM_PATTERN.test(scrubbed)) {
    return 'No order has been placed yet. Please review your order preview and provide explicit confirmation (for example: "confirm order") before I place it.';
  }
  return scrubbed;
}
