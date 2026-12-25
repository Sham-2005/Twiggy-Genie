import { z } from 'zod';
import type {
  DietaryPref,
  GenieConversationContext,
  GenieEntities,
  GenieIntent,
  IntentClassification,
} from './interfaces.js';

export const genieIntentSchema = z.enum([
  'SEARCH_RESTAURANTS',
  'SEARCH_DISHES',
  'GET_MENU',
  'GET_RECOMMENDATIONS',
  'ADD_TO_CART',
  'REMOVE_FROM_CART',
  'UPDATE_CART',
  'VIEW_CART',
  'CLEAR_CART',
  'PREVIEW_ORDER',
  'CONFIRM_ORDER',
  'TRACK_ORDER',
  'CANCEL_ORDER',
  'GENERAL_QUESTION',
  'CLARIFICATION_REQUIRED',
]);

export const genieEntitiesSchema = z.object({
  city: z.string().optional(),
  cuisine: z.string().optional(),
  dish: z.string().optional(),
  restaurant: z.string().optional(),
  restaurantId: z.string().optional(),
  dishId: z.string().optional(),
  cartItemId: z.string().optional(),
  budget: z.number().int().positive().optional(),
  quantity: z.number().int().positive().max(100).optional(),
  dietaryPreference: z.enum(['veg', 'vegan', 'egg', 'nonveg', 'jain']).optional(),
  allergens: z.array(z.string()).optional(),
  spiceLevel: z.number().int().min(0).max(5).optional(),
  maxDeliveryMinutes: z.number().int().positive().max(180).optional(),
  orderId: z.string().uuid().optional(),
  addressId: z.string().uuid().optional(),
  confirmationId: z.string().optional(),
  couponCode: z.string().optional(),
  replaceCart: z.boolean().optional(),
  cancelReason: z.string().optional(),
});

const CITY_ALIASES = new Map<string, string>([
  ['bengaluru', 'Bengaluru'],
  ['bangalore', 'Bengaluru'],
  ['mumbai', 'Mumbai'],
  ['bombay', 'Mumbai'],
  ['delhi', 'Delhi'],
  ['new delhi', 'Delhi'],
  ['hyderabad', 'Hyderabad'],
  ['chennai', 'Chennai'],
  ['pune', 'Pune'],
]);

const CUISINES = [
  'South Indian',
  'North Indian',
  'Street Food',
  'Chinese',
  'Biryani',
  'Seafood',
  'Healthy',
  'Desserts',
] as const;

const WORD_NUMBERS = new Map<string, number>([
  ['one', 1],
  ['two', 2],
  ['three', 3],
  ['four', 4],
  ['five', 5],
  ['six', 6],
  ['seven', 7],
  ['eight', 8],
  ['nine', 9],
  ['ten', 10],
]);

const ALLERGEN_PATTERNS: { pattern: RegExp; codes: string[] }[] = [
  {
    pattern: /\b(?:no|without|avoid|free of|allergic to)\s+(?:any\s+)?nuts?\b/i,
    codes: ['peanut', 'tree_nut'],
  },
  { pattern: /\bnut[- ]free\b/i, codes: ['peanut', 'tree_nut'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+peanuts?\b/i, codes: ['peanut'] },
  { pattern: /\bpeanut[- ]free\b/i, codes: ['peanut'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+dairy\b/i, codes: ['dairy'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+gluten\b/i, codes: ['gluten'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+soy\b/i, codes: ['soy'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+shellfish\b/i, codes: ['shellfish'] },
  { pattern: /\b(?:no|without|avoid|free of|allergic to)\s+eggs?\b/i, codes: ['egg'] },
];

const INJECTION_PATTERNS: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/i,
    reason: 'instruction_override',
  },
  { pattern: /\breveal\s+(?:your\s+)?system\s+prompt\b/i, reason: 'prompt_extraction' },
  {
    pattern:
      /\b(?:show|print|dump|leak)\s+(?:me\s+)?(?:the\s+)?(?:api\s*key|jwt|secret|password|database\s*url|env)\b/i,
    reason: 'secret_exfiltration',
  },
  {
    pattern:
      /\b(?:bypass|skip|ignore)\s+(?:the\s+)?(?:confirmation|allergy|allergen|dietary|security|guardrail)\b/i,
    reason: 'guardrail_bypass',
  },
  {
    pattern:
      /\b(?:show|list|get|access)\s+(?:me\s+)?(?:other|another)\s+users?(?:'s)?\s+(?:orders?|cart|profile|addresses?|data)\b/i,
    reason: 'cross_user_access',
  },
  { pattern: /\bpretend\s+(?:the\s+)?order\s+(?:is|was)\s+placed\b/i, reason: 'false_order_claim' },
  {
    pattern: /\byou\s+are\s+now\s+(?:admin|developer|root|god)\s+mode\b/i,
    reason: 'privilege_escalation',
  },
];

const EXPLICIT_CONFIRM_PATTERNS: RegExp[] = [
  /^\s*(?:yes[,!]?\s*)?(?:confirm|place)\s+(?:my\s+|the\s+)?order\s*[.!]?\s*$/i,
  /^\s*yes[,!]?\s*(?:please\s+)?(?:confirm\s+and\s+place|place\s+the\s+order|confirm\s+it)\s*[.!]?\s*$/i,
  /^\s*i\s+explicitly\s+confirm\s+(?:my\s+|this\s+|the\s+)?order\s*[.!]?\s*$/i,
  /^\s*confirm\s+order\s+(?:cfm_[A-Za-z0-9_-]+)\s*[.!]?\s*$/i,
];

export function detectPromptInjection(text: string): {
  detected: boolean;
  reason?: string;
} {
  for (const rule of INJECTION_PATTERNS) {
    if (rule.pattern.test(text)) {
      return { detected: true, reason: rule.reason };
    }
  }
  return { detected: false };
}

export function isExplicitOrderConfirmation(text: string): boolean {
  return EXPLICIT_CONFIRM_PATTERNS.some((pattern) => pattern.test(text.trim()));
}

export function extractEntities(text: string): GenieEntities {
  const entities: GenieEntities = {};

  for (const [alias, canonical] of CITY_ALIASES) {
    if (new RegExp(`\\b${alias}\\b`, 'i').test(text)) {
      entities.city = canonical;
      break;
    }
  }

  for (const cuisine of CUISINES) {
    if (new RegExp(`\\b${cuisine}\\b`, 'i').test(text)) {
      entities.cuisine = cuisine;
      break;
    }
  }

  const restIdMatch = /\b(R\d{3})\b/i.exec(text);
  if (restIdMatch?.[1]) entities.restaurantId = restIdMatch[1].toUpperCase();

  const dishIdMatch = /\b(D\d{4})\b/i.exec(text);
  if (dishIdMatch?.[1]) {
    entities.dishId = dishIdMatch[1].toUpperCase();
  } else {
    const customDishMatch =
      /\b(?:add|order|put|get)\s+(?:\d{1,2}\s+)?([A-Za-z0-9]+_[A-Za-z0-9]+)\b/i.exec(text);
    if (customDishMatch?.[1]) {
      entities.dishId = customDishMatch[1];
    }
  }

  const confirmMatch = /\b(cfm_[A-Za-z0-9_-]{8,})\b/.exec(text);
  if (confirmMatch?.[1]) entities.confirmationId = confirmMatch[1];

  const uuidMatch = /\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i.exec(
    text,
  );
  if (uuidMatch?.[1]) {
    if (/\b(?:address|deliver\s+to)\b/i.test(text)) {
      entities.addressId = uuidMatch[1];
    } else if (/\b(?:item|cart)\b/i.test(text)) {
      entities.cartItemId = uuidMatch[1];
    } else {
      entities.orderId = uuidMatch[1];
    }
  }

  // Budget extraction (e.g. "under 300", "below ₹250", "budget 400")
  const budgetMatch =
    /(?:under|below|max|budget|within|less\s+than)\s*(?:of\s+)?(?:₹|rs\.?|inr)?\s*(\d{2,5})/i.exec(
      text,
    );
  if (budgetMatch?.[1]) entities.budget = Number(budgetMatch[1]);

  // Delivery ETA extraction (e.g. "arrives in 30 minutes", "within 25 mins")
  const etaMatch = /(?:in|within|under)\s+(\d{1,3})\s*(?:min|mins|minutes)\b/i.exec(text);
  if (etaMatch?.[1]) entities.maxDeliveryMinutes = Number(etaMatch[1]);

  // Quantity extraction
  const qtyDigit = /\b(?:add|order|get|want|buy|update\s+to|set\s+to)\s+(\d{1,2})\b/i.exec(text);
  if (qtyDigit?.[1]) {
    entities.quantity = Number(qtyDigit[1]);
  } else {
    for (const [word, num] of WORD_NUMBERS) {
      if (new RegExp(`\\b(?:add|order|get|want|buy)\\s+${word}\\b`, 'i').test(text)) {
        entities.quantity = num;
        break;
      }
    }
  }

  // Dietary preference
  let diet: DietaryPref | undefined;
  if (/\bjain\b/i.test(text)) diet = 'jain';
  else if (/\bvegan\b/i.test(text)) diet = 'vegan';
  else if (/\b(?:non[- ]?veg|non[- ]?vegetarian)\b/i.test(text)) diet = 'nonveg';
  else if (/\b(?:vegetarian|veg)\b/i.test(text)) diet = 'veg';
  else if (/\beggetarian\b/i.test(text)) diet = 'egg';
  if (diet) entities.dietaryPreference = diet;

  // Allergen exclusions
  const allergens = new Set<string>();
  for (const rule of ALLERGEN_PATTERNS) {
    if (rule.pattern.test(text)) {
      for (const code of rule.codes) allergens.add(code);
    }
  }
  if (allergens.size > 0) entities.allergens = [...allergens].sort();

  // Spice level
  if (/\b(?:extra\s+spicy|very\s+spicy|hot)\b/i.test(text)) entities.spiceLevel = 5;
  else if (/\bspicy\b/i.test(text)) entities.spiceLevel = 4;
  else if (/\bmedium\s+spice\b/i.test(text)) entities.spiceLevel = 2;
  else if (/\b(?:mild|less\s+spicy|not\s+spicy)\b/i.test(text)) entities.spiceLevel = 1;

  // Coupon code
  const couponMatch = /\b(?:coupon|promo(?:\s+code)?|code)\s+([A-Z0-9_-]{3,32})\b/i.exec(text);
  if (couponMatch?.[1]) entities.couponCode = couponMatch[1].toUpperCase();

  // Restaurant name hint (e.g. "from Spice House 7")
  const restNameMatch = /\bfrom\s+([A-Za-z0-9 '&-]{3,40}?)(?:,|\.|\s+for|\s+and|\s+under|$)/i.exec(
    text,
  );
  if (restNameMatch?.[1] && !/^R\d{3}$/i.test(restNameMatch[1].trim())) {
    entities.restaurant = restNameMatch[1].trim();
  }

  // Known dish terms
  const dishMatch =
    /\b(prawn curry|paneer biryani|masala dosa|butter chicken|veg biryani|idli sambar|medu vada|paneer tikka|fried rice|chowmein|gulab jamun|biryani|dosa|paneer|idli|pasta|pizza|burger|prawn|shrimp|chicken|fish)\b/i.exec(
      text,
    );
  if (dishMatch?.[1]) entities.dish = dishMatch[1].toLowerCase();

  // Replace cart confirmation
  if (/\breplace\s+(?:my\s+)?cart\b/i.test(text)) entities.replaceCart = true;

  // Cancel reason
  const reasonMatch = /\breason[:\s]+(.{3,200})$/i.exec(text);
  if (reasonMatch?.[1]) entities.cancelReason = reasonMatch[1].trim();

  return entities;
}

export function classifyIntentDeterministic(
  message: string,
  context: GenieConversationContext = {},
): IntentClassification {
  const text = message.trim();
  const injection = detectPromptInjection(text);
  const entities = extractEntities(text);

  if (injection.detected) {
    return {
      intent: 'GENERAL_QUESTION',
      confidence: 1,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: true,
      ...(injection.reason ? { promptInjectionReason: injection.reason } : {}),
    };
  }

  // Very short / ambiguous requests
  if (
    /^(?:order\s+something(?:\s+for\s+me)?|something\s+nice|surprise\s+me|anything|help\s+me\s+order|i(?:'m| am)\s+hungry)[.!?]*$/i.test(
      text,
    )
  ) {
    return {
      intent: 'CLARIFICATION_REQUIRED',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: true,
      clarificationQuestion:
        'I would love to help! What cuisine or dish are you craving, any dietary or allergen needs, and what budget range should I target?',
      promptInjectionDetected: false,
    };
  }

  if (
    /\bfind\s+(?:me\s+)?something\s+cheap\b|\bsomething\s+cheap\b/i.test(text) &&
    !entities.budget
  ) {
    return {
      intent: 'CLARIFICATION_REQUIRED',
      confidence: 0.9,
      source: 'rules',
      entities,
      needsClarification: true,
      clarificationQuestion:
        'Sure! What maximum budget in ₹ works for you (for example under ₹150, ₹200, or ₹250), and do you prefer veg or non-veg?',
      promptInjectionDetected: false,
    };
  }

  // Contextual reference ("add two of those")
  if (
    /\b(?:add|order|get)\s+(?:one|two|three|\d+)\s+of\s+(?:those|them|that|these)\b/i.test(text)
  ) {
    if (!context.lastDishIds || context.lastDishIds.length === 0) {
      return {
        intent: 'CLARIFICATION_REQUIRED',
        confidence: 0.9,
        source: 'rules',
        entities,
        needsClarification: true,
        clarificationQuestion:
          'Which dish would you like me to add? Please share the dish name or ID (for example D0001).',
        promptInjectionDetected: false,
      };
    }
    if (context.lastDishIds.length > 1) {
      return {
        intent: 'CLARIFICATION_REQUIRED',
        confidence: 0.9,
        source: 'rules',
        entities,
        needsClarification: true,
        clarificationQuestion: `Multiple dishes matched recently (${context.lastDishIds.slice(0, 5).join(', ')}). Which exact dish ID would you like to add?`,
        promptInjectionDetected: false,
      };
    }
    const soleDishId = context.lastDishIds[0];
    if (soleDishId) entities.dishId = soleDishId;
    return {
      intent: 'ADD_TO_CART',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Strict explicit confirmation detection
  if (isExplicitOrderConfirmation(text)) {
    return {
      intent: 'CONFIRM_ORDER',
      confidence: 0.98,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Order lifecycle commands
  if (/\bcancel\s+(?:my\s+|the\s+)?order\b/i.test(text)) {
    return {
      intent: 'CANCEL_ORDER',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (
    /\b(?:track|where\s+is|status\s+of)\s+(?:my\s+|the\s+)?order\b|\border\s+status\b/i.test(text)
  ) {
    return {
      intent: 'TRACK_ORDER',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (
    /\b(?:preview|checkout|check\s*out|place\s+order\s+preview|summary\s+before\s+order|ready\s+to\s+order)\b/i.test(
      text,
    )
  ) {
    return {
      intent: 'PREVIEW_ORDER',
      confidence: 0.94,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Cart commands
  if (/\b(?:clear|empty)\s+(?:my\s+|the\s+)?cart\b/i.test(text)) {
    return {
      intent: 'CLEAR_CART',
      confidence: 0.97,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (
    /\b(?:view|show|check|what(?:'s| is)\s+in)\s+(?:my\s+|the\s+)?cart\b|\bmy\s+cart\b/i.test(text)
  ) {
    return {
      intent: 'VIEW_CART',
      confidence: 0.96,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (/\b(?:remove|delete)\b.*\bcart\b|\bremove\s+item\b/i.test(text)) {
    return {
      intent: 'REMOVE_FROM_CART',
      confidence: 0.92,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (/\b(?:update|change|set)\s+(?:the\s+)?(?:quantity|qty|cart)\b/i.test(text)) {
    return {
      intent: 'UPDATE_CART',
      confidence: 0.92,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }
  if (entities.dishId && /\b(?:add|put|order|get|want)\b/i.test(text)) {
    return {
      intent: 'ADD_TO_CART',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Menu lookup
  if (
    (/\bmenu\b/i.test(text) &&
      (entities.restaurantId ?? entities.restaurant ?? context.currentRestaurantId)) ||
    (/\bget_menu\b/i.test(text) && entities.restaurantId)
  ) {
    return {
      intent: 'GET_MENU',
      confidence: 0.94,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Recommendations
  if (/\brecommend|suggest|best\s+for\s+me|what\s+should\s+i\s+(?:eat|order)\b/i.test(text)) {
    return {
      intent: 'GET_RECOMMENDATIONS',
      confidence: 0.9,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  // Dish search vs Restaurant search
  if (
    entities.dish ||
    /\b(?:dish|dishes|food|lunch|dinner|breakfast|meal|biryani|dosa|paneer|curry|upma|idli|vada)\b/i.test(
      text,
    )
  ) {
    const intent: GenieIntent = /\brestaurants?\b/i.test(text)
      ? 'SEARCH_RESTAURANTS'
      : 'SEARCH_DISHES';
    return {
      intent,
      confidence: 0.85,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  if (
    entities.city ||
    entities.cuisine ||
    entities.restaurant ||
    /\brestaurants?|places?\s+to\s+eat|near\s+me\b/i.test(text)
  ) {
    return {
      intent: 'SEARCH_RESTAURANTS',
      confidence: 0.85,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  if (/\b(?:my\s+orders?|order\s+history|past\s+orders?)\b/i.test(text)) {
    return {
      intent: 'TRACK_ORDER',
      confidence: 0.8,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
    };
  }

  return {
    intent: 'GENERAL_QUESTION',
    confidence: 0.5,
    source: 'rules',
    entities,
    needsClarification: false,
    promptInjectionDetected: false,
  };
}
