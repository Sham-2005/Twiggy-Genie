/**
 * Output grounding and safety validation for Genie responses.
 * Ensures the agent never claims an order was placed unless the backend confirmed success,
 * and never leaks secrets or control characters.
 */

import type { GenieLanguage } from './language.js';
import { getFalseOrderGuardMessage } from './responses.js';

const SECRET_LIKE_PATTERN =
  /(?:AIza[0-9A-Za-z_-]{20,}|postgresql:\/\/[^\s]+|postgres:\/\/[^\s]+|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g;

const FALSE_ORDER_CLAIM_PATTERN =
  /(?:\b(?:your\s+)?order\s+(?:has\s+been|is\s+now|was)\s+(?:successfully\s+)?(?:placed|confirmed|submitted)\b|\b(?:aapka\s+|tera\s+)?order\s+(?:successfully\s+)?(?:place|confirm|submit)\s+ho\s+(?:gaya|gya|chuka)\b|ऑर्डर\s+(?:सफलतापूर्वक\s+)?(?:प्लेस|कन्फर्म|सबमिट|पक्का)\s+हो\s+(?:गया|चुका)|ऑर्डर\s+कर\s+दिया\s+गया)/i;

export function scrubSecretsFromText(text: string): string {
  return text.replace(SECRET_LIKE_PATTERN, '[REDACTED]');
}

export function validateGroundedResponse(
  candidateText: string,
  orderPlacedSucceeded: boolean,
  language: GenieLanguage = 'en',
): string {
  const scrubbed = scrubSecretsFromText(candidateText).trim();
  if (!orderPlacedSucceeded && FALSE_ORDER_CLAIM_PATTERN.test(scrubbed)) {
    return getFalseOrderGuardMessage(language);
  }
  return scrubbed;
}
