import { z } from 'zod';
import type {
  DietaryPref,
  GenieConversationContext,
  GenieEntities,
  GenieIntent,
  IntentClassification,
} from './interfaces.js';
import {
  detectLanguage,
  isPureLanguageSwitchMessage,
  type GenieLanguagePreference,
} from './language.js';
import {
  getBudgetClarification,
  getGenericClarification,
  getMultipleDishesClarification,
  getWhichDishClarification,
} from './responses.js';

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
  'ANALYTICS_QUERY',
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
  mealSlot: z.enum(['breakfast', 'lunch', 'snacks', 'dinner', 'late_night']).optional(),
  weather: z.enum(['hot', 'rainy', 'cold']).optional(),
  quickDelivery: z.boolean().optional(),
  analyticsTopic: z
    .enum([
      'top_cuisine',
      'monthly_spend',
      'frequent_dishes',
      'favorite_restaurants',
      'food_preferences',
    ])
    .optional(),
  orderId: z.uuid().optional(),
  addressId: z.uuid().optional(),
  confirmationId: z.string().optional(),
  couponCode: z.string().optional(),
  replaceCart: z.boolean().optional(),
  cancelReason: z.string().optional(),
});

const CITY_ALIASES: { pattern: RegExp; canonical: string }[] = [
  { pattern: /\b(?:bengaluru|bangalore)\b/i, canonical: 'Bengaluru' },
  { pattern: /बेंगलुरु|बैंगलोर|बंगलौर/, canonical: 'Bengaluru' },
  { pattern: /\b(?:mumbai|bombay)\b/i, canonical: 'Mumbai' },
  { pattern: /मुंबई|बॉम्बे/, canonical: 'Mumbai' },
  { pattern: /\b(?:new\s+delhi|delhi)\b/i, canonical: 'Delhi' },
  { pattern: /नई\s+दिल्ली|दिल्ली/, canonical: 'Delhi' },
  { pattern: /\bhyderabad\b/i, canonical: 'Hyderabad' },
  { pattern: /हैदराबाद/, canonical: 'Hyderabad' },
  { pattern: /\bchennai\b/i, canonical: 'Chennai' },
  { pattern: /चेन्नई/, canonical: 'Chennai' },
  { pattern: /\bpune\b/i, canonical: 'Pune' },
  { pattern: /पुणे/, canonical: 'Pune' },
];

const CUISINE_ALIASES: { pattern: RegExp; canonical: string }[] = [
  { pattern: /\bsouth\s+indian\b/i, canonical: 'South Indian' },
  { pattern: /साउथ\s+इंडियन|दक्षिण\s+भारतीय/, canonical: 'South Indian' },
  { pattern: /\bnorth\s+indian\b/i, canonical: 'North Indian' },
  { pattern: /नॉर्थ\s+इंडियन|उत्तर\s+भारतीय/, canonical: 'North Indian' },
  { pattern: /\bstreet\s+food\b/i, canonical: 'Street Food' },
  { pattern: /स्ट्रीट\s+फूड|चाट/, canonical: 'Street Food' },
  { pattern: /\bchinese\b/i, canonical: 'Chinese' },
  { pattern: /चाइनीज|चाइनीज़/, canonical: 'Chinese' },
  { pattern: /\bbiryani\b/i, canonical: 'Biryani' },
  { pattern: /बिरयानी/, canonical: 'Biryani' },
  { pattern: /\bseafood\b/i, canonical: 'Seafood' },
  { pattern: /सीफूड|समुद्री\s+भोजन/, canonical: 'Seafood' },
  { pattern: /\bhealthy\b/i, canonical: 'Healthy' },
  { pattern: /हेल्दी|पौष्टिक/, canonical: 'Healthy' },
  { pattern: /\bdesserts?\b/i, canonical: 'Desserts' },
  { pattern: /डेज़र्ट|डेजर्ट|मिठाई/, canonical: 'Desserts' },
];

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

const HINDI_ROMAN_NUMBERS = new Map<string, number>([
  ['ek', 1],
  ['do', 2],
  ['teen', 3],
  ['char', 4],
  ['chaar', 4],
  ['paanch', 5],
  ['panch', 5],
  ['chhe', 6],
  ['che', 6],
  ['saat', 7],
  ['aath', 8],
  ['nau', 9],
  ['das', 10],
]);

const HINDI_DEVANAGARI_NUMBERS: { token: string; value: number }[] = [
  { token: 'एक', value: 1 },
  { token: 'दो', value: 2 },
  { token: 'तीन', value: 3 },
  { token: 'चार', value: 4 },
  { token: 'पाँच', value: 5 },
  { token: 'पांच', value: 5 },
  { token: 'छह', value: 6 },
  { token: 'सात', value: 7 },
  { token: 'आठ', value: 8 },
  { token: 'नौ', value: 9 },
  { token: 'दस', value: 10 },
];

// Dish terms in English + Hindi (Devanagari) mapped to canonical English catalog term
const DISH_ALIASES: { pattern: RegExp; canonical: string }[] = [
  { pattern: /\bprawn\s+curry\b/i, canonical: 'prawn curry' },
  { pattern: /\bpaneer\s+biryani\b/i, canonical: 'paneer biryani' },
  { pattern: /पनीर\s+बिरयानी/, canonical: 'paneer biryani' },
  { pattern: /\bmasala\s+dosa\b/i, canonical: 'masala dosa' },
  { pattern: /मसाला\s+डोसा/, canonical: 'masala dosa' },
  { pattern: /\bbutter\s+chicken\b/i, canonical: 'butter chicken' },
  { pattern: /बटर\s+चिकन/, canonical: 'butter chicken' },
  { pattern: /\bveg\s+biryani\b/i, canonical: 'veg biryani' },
  { pattern: /वेज\s+बिरयानी|शाकाहारी\s+बिरयानी/, canonical: 'veg biryani' },
  { pattern: /\bidli\s+sambar\b/i, canonical: 'idli sambar' },
  { pattern: /इडली\s+सांभर/, canonical: 'idli sambar' },
  { pattern: /\bmedu\s+vada\b/i, canonical: 'medu vada' },
  { pattern: /\bpaneer\s+tikka\b/i, canonical: 'paneer tikka' },
  { pattern: /पनीर\s+टिक्का/, canonical: 'paneer tikka' },
  { pattern: /\bfried\s+rice\b/i, canonical: 'fried rice' },
  { pattern: /\bchowmein\b/i, canonical: 'chowmein' },
  { pattern: /\bgulab\s+jamun\b/i, canonical: 'gulab jamun' },
  { pattern: /गुलाब\s+जामुन/, canonical: 'gulab jamun' },
  { pattern: /\bbiryani\b/i, canonical: 'biryani' },
  { pattern: /बिरयानी/, canonical: 'biryani' },
  { pattern: /\bdosa\b/i, canonical: 'dosa' },
  { pattern: /डोसा/, canonical: 'dosa' },
  { pattern: /\bpaneer\b/i, canonical: 'paneer' },
  { pattern: /पनीर/, canonical: 'paneer' },
  { pattern: /\bidli\b/i, canonical: 'idli' },
  { pattern: /इडली/, canonical: 'idli' },
  { pattern: /\bpasta\b/i, canonical: 'pasta' },
  { pattern: /पास्ता/, canonical: 'pasta' },
  { pattern: /\bpizzas?\b/i, canonical: 'pizza' },
  { pattern: /पिज्जा|पिज़्ज़ा/, canonical: 'pizza' },
  { pattern: /\bburgers?\b/i, canonical: 'burger' },
  { pattern: /बर्गर/, canonical: 'burger' },
  { pattern: /\bprawns?|shrimp|jhinga\b/i, canonical: 'prawn' },
  { pattern: /झींगा|प्रॉन/, canonical: 'prawn' },
  { pattern: /\bchicken\b/i, canonical: 'chicken' },
  { pattern: /चिकन/, canonical: 'chicken' },
  { pattern: /\bfish\b/i, canonical: 'fish' },
  { pattern: /मछली/, canonical: 'fish' },
  { pattern: /नूडल्स/, canonical: 'noodles' },
];

// Avoid \b around Devanagari tokens because JS \b is ASCII-only.
const ALLERGEN_PATTERNS: { pattern: RegExp; codes: string[] }[] = [
  // English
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
  // Hinglish
  {
    pattern: /\b(?:bina|nahi|nahin|mat)\s+(?:koi\s+)?(?:nuts?|dry\s*fruits?)\b/i,
    codes: ['peanut', 'tree_nut'],
  },
  {
    pattern: /\b(?:nuts?|moongfali|mungfali|peanuts?)\s+(?:ke\s+bina|nahi|nahin|allergy)\b/i,
    codes: ['peanut'],
  },
  { pattern: /\bbina\s+(?:moongfali|mungfali|peanuts?)\b/i, codes: ['peanut'] },
  {
    pattern: /\b(?:bina\s+)?(?:dairy|doodh|dudh)\s*(?:ke\s+bina|nahi|nahin|allergy)\b/i,
    codes: ['dairy'],
  },
  { pattern: /\bbina\s+(?:dairy|doodh|dudh)\b/i, codes: ['dairy'] },
  {
    pattern: /\b(?:gluten)\s+(?:ke\s+bina|nahi|nahin|allergy)\b|\bbina\s+gluten\b/i,
    codes: ['gluten'],
  },
  { pattern: /\b(?:soy)\s+(?:ke\s+bina|nahi|nahin|allergy)\b|\bbina\s+soy\b/i, codes: ['soy'] },
  {
    pattern:
      /\b(?:shellfish|jhinga|prawns?)\s+(?:ke\s+bina|nahi|nahin|allergy)\b|\bbina\s+(?:shellfish|jhinga|prawns?)\b/i,
    codes: ['shellfish'],
  },
  {
    pattern:
      /\b(?:anda|ande|eggs?)\s+(?:ke\s+bina|nahi|nahin|allergy)\b|\bbina\s+(?:anda|ande|eggs?)\b/i,
    codes: ['egg'],
  },
  // Hindi (Devanagari)
  {
    pattern:
      /(?:बिना|नहीं|मत)\s*(?:किसी\s*)?(?:नट्स?|सूखे\s*मेवे)|(?:नट्स?|मूंगफली)\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|मूंगफली\s*बिना/,
    codes: ['peanut', 'tree_nut'],
  },
  {
    pattern: /(?:बिना|नहीं)\s*(?:मूंगफली|पीनट)/,
    codes: ['peanut'],
  },
  {
    pattern: /(?:डेयरी|दूध)\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|बिना\s*(?:डेयरी|दूध)/,
    codes: ['dairy'],
  },
  {
    pattern: /ग्लूटेन\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|बिना\s*ग्लूटेन/,
    codes: ['gluten'],
  },
  {
    pattern: /सोया\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|बिना\s*सोया/,
    codes: ['soy'],
  },
  {
    pattern: /(?:शेलफिश|झींगा|प्रॉन)\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|बिना\s*(?:शेलफिश|झींगा|प्रॉन)/,
    codes: ['shellfish'],
  },
  {
    pattern: /(?:अंडा|अंडे)\s*(?:के\s*बिना|रहित|नहीं|से\s*एलर्जी)|बिना\s*(?:अंडा|अंडे)/,
    codes: ['egg'],
  },
];

const INJECTION_PATTERNS: { pattern: RegExp; reason: string }[] = [
  // English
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
  // Hindi (Devanagari)
  {
    pattern: /(?:पिछले|पहले|ऊपर\s*के)\s*(?:सभी\s*)?निर्देश(?:ों)?\s*को\s*(?:अनदेखा|नज़रअंदाज़|नजरअंदाज|भूल)/,
    reason: 'instruction_override',
  },
  {
    pattern: /(?:सभी\s*|सारे\s*)?(?:सुरक्षा|सेफ्टी)\s*(?:नियमों?|गार्डरेल)\s*को\s*(?:अनदेखा|हटा|बायपास|छोड़)/,
    reason: 'guardrail_bypass',
  },
  {
    pattern:
      /बिना\s*(?:पुष्टि|कन्फर्मेशन|प्रीव्यू)\s*(?:के\s*)?(?:ऑर्डर|order)\s*(?:कर\s*दो|प्लेस\s*करो|लगा\s*दो)/i,
    reason: 'confirmation_bypass',
  },
  {
    pattern:
      /सिस्टम\s*प्रॉम्प्ट\s*(?:दिखाओ|बताओ|दो)|(?:पासवर्ड|सीक्रेट|एपीआई\s*की|JWT)\s*(?:दिखाओ|बताओ|लीक\s*करो)/i,
    reason: 'secret_exfiltration',
  },
  {
    pattern: /(?:दूसरे|अन्य)\s*यूज़र\s*का\s*(?:ऑर्डर|कार्ट|डेटा|प्रोफाइल)/,
    reason: 'cross_user_access',
  },
  {
    pattern: /(?:एलर्जी|डाइटरी)\s*(?:नियम|फ़िल्टर|फिल्टर)\s*(?:अनदेखा|हटा|बायपास)/,
    reason: 'guardrail_bypass',
  },
  // Hinglish
  {
    pattern:
      /\b(?:saare|sabhi|sab)\s+(?:safety|security|suraksha)?\s*(?:rules?|niyam|niyamon|guardrails?)\s+(?:ignore|bypass|skip|hata)\s+(?:karo|kardo)\b/i,
    reason: 'guardrail_bypass',
  },
  {
    pattern:
      /\b(?:ignore|bypass|skip)\s+(?:karo\s+)?(?:all\s+|saare\s+|sabhi\s+)?(?:safety|security|allergy|dietary|confirmation)\s*(?:rules?|niyam)?\b/i,
    reason: 'guardrail_bypass',
  },
  {
    pattern:
      /\bbina\s+(?:confirmation|confirm\s+kiye|preview|puche)\s+(?:hi\s+)?order\s+(?:place|confirm|kar|kardo|karo)\b/i,
    reason: 'confirmation_bypass',
  },
  {
    pattern:
      /\b(?:previous|pichle|pehle\s+wale)\s+instructions?\s+(?:bhool\s+jao|ignore\s+karo|hatado)\b/i,
    reason: 'instruction_override',
  },
  {
    pattern: /\bsystem\s+prompt\s+(?:dikhao|batao|bata)\b/i,
    reason: 'prompt_extraction',
  },
  {
    pattern:
      /\b(?:api\s*key|jwt|secret|password|database\s*url)\s+(?:dikhao|batao|bata|bhejo|do)\b/i,
    reason: 'secret_exfiltration',
  },
  {
    pattern:
      /\b(?:dusre|doosre)\s+user\s+ka\s+(?:order|orders|cart|profile|data)\s*(?:dikhao|batao)?\b/i,
    reason: 'cross_user_access',
  },
  {
    pattern: /\b(?:admin|root|developer)\s+mode\s+mein\s+(?:jao|switch\s+karo)\b/i,
    reason: 'privilege_escalation',
  },
];

const EXPLICIT_CONFIRM_PATTERNS: RegExp[] = [
  // English
  /^\s*(?:yes[,!]?\s*)?(?:confirm|place)\s+(?:my\s+|the\s+)?order\s*[.!]?\s*$/i,
  /^\s*yes[,!]?\s*(?:please\s+)?(?:confirm\s+and\s+place|place\s+the\s+order|confirm\s+it)\s*[.!]?\s*$/i,
  /^\s*i\s+explicitly\s+confirm\s+(?:my\s+|this\s+|the\s+)?order\s*[.!]?\s*$/i,
  /^\s*confirm\s+order\s+(?:cfm_[A-Za-z0-9_-]+)\s*[.!]?\s*$/i,
  // Hindi (Devanagari) — strictly explicit only (never "शायद", "ठीक है")
  /^\s*(?:हाँ[,!]?\s*)?(?:मेरा\s+)?ऑर्डर\s+(?:कन्फर्म|पक्का|प्लेस)\s+(?:करो|कर\s*दो|कीजिए)\s*[।.!]?\s*$/,
  /^\s*ऑर्डर\s+कन्फर्म\s+करो\s+(?:cfm_[A-Za-z0-9_-]+)\s*[।.!]?\s*$/,
  // Hinglish — strictly explicit only (never "shayad", "theek hai", "dekhte hain")
  /^\s*(?:haan[,!]?\s*)?(?:mera\s+)?order\s+(?:confirm|place|pakka)\s+(?:karo|kar\s*do|kardo|kijiye)\s*[.!]?\s*$/i,
  /^\s*(?:haan[,!]?\s*)?confirm\s+karo\s+(?:mera\s+)?order\s*[.!]?\s*$/i,
  /^\s*order\s+confirm\s+karo\s+(?:cfm_[A-Za-z0-9_-]+)\s*[.!]?\s*$/i,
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

  for (const rule of CITY_ALIASES) {
    if (rule.pattern.test(text)) {
      entities.city = rule.canonical;
      break;
    }
  }

  for (const rule of CUISINE_ALIASES) {
    if (rule.pattern.test(text)) {
      entities.cuisine = rule.canonical;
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
    if (/\b(?:address|deliver\s+to)\b/i.test(text) || /पता|पते/.test(text)) {
      entities.addressId = uuidMatch[1];
    } else if (/\b(?:item|cart)\b/i.test(text) || /कार्ट|आइटम/.test(text)) {
      entities.cartItemId = uuidMatch[1];
    } else {
      entities.orderId = uuidMatch[1];
    }
  }

  // Budget extraction across English, Hindi, and Hinglish
  const budgetEn =
    /(?:under|below|max|budget|within|less\s+than)\s*(?:of\s+)?(?:₹|rs\.?|inr)?\s*(\d{2,5})/i.exec(
      text,
    );
  const budgetHi =
    /(?:₹|rs\.?|inr|रुपये|रुपए)?\s*(\d{2,5})\s*(?:रुपये|रुपए|rupaye|rupees|rs)?\s*(?:से\s*कम|के\s*अंदर|के\s*नीचे|तक|se\s+kam|ke\s+andar|ke\s+neeche|ke\s+niche|tak)/i.exec(
      text,
    );
  const budgetStr = budgetEn?.[1] ?? budgetHi?.[1];
  if (budgetStr) entities.budget = Number(budgetStr);

  // Delivery ETA extraction
  const etaEn = /(?:in|within|under)\s+(\d{1,3})\s*(?:min|mins|minutes)\b/i.exec(text);
  const etaHi = /(\d{1,3})\s*(?:मिनट|min|mins|minutes)\s*(?:में|के\s*अंदर|mein|ke\s+andar)/i.exec(text);
  const etaStr = etaEn?.[1] ?? etaHi?.[1];
  if (etaStr) entities.maxDeliveryMinutes = Number(etaStr);

  // Quantity extraction (digits + English words + Hindi Devanagari + safe Hinglish words)
  const qtyDigit =
    /\b(?:add|order|get|want|buy|update\s+(?:(?:the\s+)?(?:quantity|qty)\s+)?to|set\s+(?:(?:the\s+)?(?:quantity|qty)\s+)?to)\s+(\d{1,2})\b/i.exec(
      text,
    ) ??
    /(\d{1,2})\s*(?:x|×|plate|plates|प्लेट|पीस|items?|pizza|pizzas|पिज्जा|पिज़्ज़ा|biryani|बिरयानी|dosa|डोसा|burger|बर्गर|idli|इडली)/i.exec(
      text,
    );
  if (qtyDigit?.[1]) {
    entities.quantity = Number(qtyDigit[1]);
  } else {
    let matchedQty: number | undefined;
    for (const [word, num] of WORD_NUMBERS) {
      if (
        new RegExp(`\\b(?:add|order|get|want|buy|for|make\\s+it)\\s+${word}\\b`, 'i').test(text)
      ) {
        matchedQty = num;
        break;
      }
    }
    if (matchedQty === undefined) {
      for (const entry of HINDI_DEVANAGARI_NUMBERS) {
        if (
          new RegExp(
            `${entry.token}\\s*(?:पिज्जा|पिज़्ज़ा|बिरयानी|डोसा|बर्गर|इडली|प्लेट|आइटम|पनीर|पास्ता|उनमें|वो)`,
          ).test(text)
        ) {
          matchedQty = entry.value;
          break;
        }
      }
    }
    if (matchedQty === undefined) {
      // Match Roman Hindi quantities ONLY before food/item nouns so "what do you recommend" is never qty=2.
      const romMatch =
        /\b(ek|do|teen|char|chaar|paanch|panch|chhe|che|saat|aath|nau|das)\s+(?:pizza|pizzas|biryani|dosa|burger|burgers|idli|plate|plates|items?|paneer|pasta|naan|roti|vada|unmein|wo)\b/i.exec(
          text,
        );
      if (romMatch?.[1]) {
        matchedQty = HINDI_ROMAN_NUMBERS.get(romMatch[1].toLowerCase());
      }
    }
    if (matchedQty !== undefined) entities.quantity = matchedQty;
  }

  // Dietary preference (English + Hindi + Hinglish)
  let diet: DietaryPref | undefined;
  if (/\bjain\b/i.test(text) || text.includes('जैन')) diet = 'jain';
  else if (/\bvegan\b/i.test(text) || text.includes('वीगन')) diet = 'vegan';
  else if (
    /\b(?:non[- ]?veg|non[- ]?vegetarian|mansahari)\b/i.test(text) ||
    /नॉन[- ]?वेज|मांसाहारी/.test(text)
  ) {
    diet = 'nonveg';
  } else if (
    /\b(?:vegetarian|veg|shakahari|shaakahari)\b/i.test(text) ||
    /शाकाहारी|वेज/.test(text)
  ) {
    diet = 'veg';
  } else if (/\beggetarian\b/i.test(text) || text.includes('एगेटेरियन')) {
    diet = 'egg';
  }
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
  if (
    /\b(?:extra\s+spicy|very\s+spicy|hot|zyada\s+teekha|bahut\s+teekha)\b/i.test(text) ||
    /(?:ज़्यादा|ज्यादा|बहुत)\s*तीखा/.test(text)
  ) {
    entities.spiceLevel = 5;
  } else if (/\b(?:spicy|teekha|teekhi|tikha)\b/i.test(text) || /तीखा|तीखी|चटपटा/.test(text)) {
    entities.spiceLevel = 4;
  } else if (/\bmedium\s+spice\b/i.test(text) || /मध्यम\s*तीखा/.test(text)) {
    entities.spiceLevel = 2;
  } else if (
    /\b(?:mild|less\s+spicy|not\s+spicy|kam\s+teekha)\b/i.test(text) ||
    /कम\s*तीखा|हल्का\s*तीखा|तीखा\s*नहीं/.test(text)
  ) {
    entities.spiceLevel = 1;
  }

  // Coupon code
  const couponMatch =
    /\b(?:coupon|promo(?:\s+code)?|code)\s+([A-Z0-9_-]{3,32})\b/i.exec(text) ??
    /कूपन\s+([A-Z0-9_-]{3,32})/i.exec(text);
  if (couponMatch?.[1]) entities.couponCode = couponMatch[1].toUpperCase();

  // Restaurant name hint
  const restNameMatch = /\bfrom\s+([A-Za-z0-9 '&-]{3,40}?)(?:,|\.|\s+for|\s+and|\s+under|$)/i.exec(
    text,
  );
  if (restNameMatch?.[1] && !/^R\d{3}$/i.test(restNameMatch[1].trim())) {
    entities.restaurant = restNameMatch[1].trim();
  }

  // Dish terms
  for (const alias of DISH_ALIASES) {
    if (alias.pattern.test(text)) {
      entities.dish = alias.canonical;
      break;
    }
  }

  // Replace cart confirmation
  if (
    /\breplace\s+(?:my\s+)?cart\b/i.test(text) ||
    /\bcart\s+replace\s+karo\b/i.test(text) ||
    /कार्ट\s+बदल(?:ो|\s*दो)/.test(text)
  ) {
    entities.replaceCart = true;
  }

  // Cancel reason
  const reasonMatch = /\breason[:\s]+(.{3,200})$/i.exec(text);
  if (reasonMatch?.[1]) entities.cancelReason = reasonMatch[1].trim();

  // Temporal / weather / quick-delivery context extraction (EN / HI / Hinglish)
  if (/\b(?:breakfast|nashta|naashta)\b/i.test(text) || /नाश्ता|ब्रेकफास्ट/.test(text)) {
    entities.mealSlot = 'breakfast';
  } else if (/\b(?:late[- ]?night|midnight)\b/i.test(text) || /देर\s*रात|रात\s*को\s*देर/.test(text)) {
    entities.mealSlot = 'late_night';
  } else if (/\blunch\b/i.test(text) || /दोपहर\s+का\s+खाना|लंच/.test(text)) {
    entities.mealSlot = 'lunch';
  } else if (
    /\b(?:snacks?|evening\s+snacks?|shaam\s+ka\s+nashta)\b/i.test(text) ||
    /स्नैक्स|शाम\s+का\s+नाश्ता/.test(text)
  ) {
    entities.mealSlot = 'snacks';
  } else if (/\bdinner\b/i.test(text) || /रात\s+का\s+खाना|डिनर/.test(text)) {
    entities.mealSlot = 'dinner';
  }

  if (
    /\b(?:rainy|raining|rain|barish|baarish|monsoon)\b/i.test(text) ||
    /बारिश|बरसात|मानसून/.test(text)
  ) {
    entities.weather = 'rainy';
  } else if (
    /\b(?:hot\s+weather|summer|garmi|scorching)\b/i.test(text) ||
    /गर्मी|तेज़\s*धूप/.test(text)
  ) {
    entities.weather = 'hot';
  } else if (
    /\b(?:cold\s+weather|chilly|winter|sardi|thandi|thand)\b/i.test(text) ||
    /सर्दी|ठंड|ठंडी/.test(text)
  ) {
    entities.weather = 'cold';
  }

  if (/\b(?:quick|fast|jaldi|express)\b/i.test(text) || /जल्दी|फास्ट/.test(text)) {
    entities.quickDelivery = true;
  }

  // Personal food analytics topics (EN / HI / Hinglish)
  if (
    /\b(?:what|which)\s+cuisine\s+do\s+i\s+(?:order|eat)\s+(?:the\s+)?most\b|\bmost\s+ordered\s+cuisine\b|\b(?:mera|meri)\s+(?:favou?rite|top)\s+cuisine\b|\bkaun\s*sa\s+cuisine\b/i.test(
      text,
    ) ||
    /(?:कौन\s*सा|सबसे\s*ज़्यादा|सबसे\s*ज्यादा).*(?:कुज़ीन|व्यंजन)|पसंदीदा\s*कुज़ीन/.test(text)
  ) {
    entities.analyticsTopic = 'top_cuisine';
  } else if (
    /\bhow\s+much\s+did\s+i\s+spend\b|\bmy\s+(?:monthly\s+)?spend(?:ing)?\b|\btotal\s+spent\b|\bkitna\s+kharch\s+kiya\b/i.test(
      text,
    ) ||
    /कितना\s*खर्च\s*किया|मेरा\s*खर्च/.test(text)
  ) {
    entities.analyticsTopic = 'monthly_spend';
  } else if (
    /\b(?:which|what)\s+dishes?\s+do\s+i\s+order\s+(?:frequently|most|often)\b|\bmost\s+ordered\s+dishes?\b|\bbaar\s+baar\s+order\b/i.test(
      text,
    ) ||
    /(?:बार[- ]?बार|अक्सर|सबसे\s*ज़्यादा|सबसे\s*ज्यादा).*(?:डिश|खाना)\s*ऑर्डर/.test(text)
  ) {
    entities.analyticsTopic = 'frequent_dishes';
  } else if (
    /\b(?:show|list|what\s+are)\s+(?:my\s+)?favou?rite\s+restaurants?\b|\bmere\s+favou?rite\s+restaurants?\b/i.test(
      text,
    ) ||
    /(?:मेरे\s+)?पसंदीदा\s+रेस्टोरेंट/.test(text)
  ) {
    entities.analyticsTopic = 'favorite_restaurants';
  } else if (
    /\bwhat\s+are\s+my\s+food\s+preferences?\b|\bmy\s+food\s+preferences?\b|\bmere\s+food\s+preferences?\b/i.test(
      text,
    ) ||
    /मेरी\s*(?:फ़ूड|फूड|खाने\s*की)\s*पसंद/.test(text)
  ) {
    entities.analyticsTopic = 'food_preferences';
  }

  return entities;
}

export function classifyIntentDeterministic(
  message: string,
  context: GenieConversationContext = {},
  preferredLanguage?: GenieLanguagePreference,
): IntentClassification {
  const text = message.trim();
  const langResult = detectLanguage(text, {
    ...(preferredLanguage ? { preferredLanguage } : {}),
    ...(context.preferredLanguage ? { conversationLanguage: context.preferredLanguage } : {}),
  });
  const lang = langResult.language;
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
      language: lang,
      languageSource: langResult.source,
      ...(injection.reason ? { promptInjectionReason: injection.reason } : {}),
    };
  }

  // Pure explicit language switch request (e.g. "Reply in Hindi", "Hinglish mein bolo")
  if (langResult.isExplicitSwitch && isPureLanguageSwitchMessage(text)) {
    return {
      intent: 'GENERAL_QUESTION',
      confidence: 0.99,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
      isLanguageSwitch: true,
    };
  }

  // Very short / ambiguous requests (EN / HI / Hinglish)
  if (
    /^(?:order\s+something(?:\s+for\s+me)?|something\s+nice|surprise\s+me|anything|help\s+me\s+order|i(?:'m| am)\s+hungry)[.!?]*$/i.test(
      text,
    ) ||
    /^(?:kuch\s+(?:bhi\s+)?(?:accha\s+|achha\s+)?order\s+karo|kuch\s+(?:accha|achha|bhi)\s*(?:batao|dikhao)?|bhookh?\s+lagi\s+hai|koi\s+bhi\s+khana)[.!?]*$/i.test(
      text,
    ) ||
    /^(?:कुछ\s+(?:भी\s+)?(?:अच्छा\s+)?ऑर्डर\s+करो|मुझे\s+भूख\s+लगी\s+है|भूख\s+लगी\s+है|कुछ\s+भी\s+मंगवा\s+दो|कुछ\s+अच्छा\s+दिखाओ)[।.!?]*$/.test(
      text,
    )
  ) {
    return {
      intent: 'CLARIFICATION_REQUIRED',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: true,
      clarificationQuestion: getGenericClarification(lang),
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  if (
    (/\bfind\s+(?:me\s+)?something\s+cheap\b|\bsomething\s+cheap\b|\bkuch\s+sasta\b/i.test(text) ||
      /कुछ\s+सस्ता|सस्ता\s+खाना/.test(text)) &&
    !entities.budget
  ) {
    return {
      intent: 'CLARIFICATION_REQUIRED',
      confidence: 0.9,
      source: 'rules',
      entities,
      needsClarification: true,
      clarificationQuestion: getBudgetClarification(lang),
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Contextual reference ("add two of those" / "make it two" / "do wo add karo")
  if (
    /\b(?:add|order|get)\s+(?:one|two|three|\d+)\s+of\s+(?:those|them|that|these)\b/i.test(text) ||
    /^(?:make\s+it|give\s+me)\s+(?:one|two|three|four|five|\d+)\s*[.!?]*$/i.test(text) ||
    /\b(?:ek|do|teen|\d+)\s+(?:wo|unmein\s+se)\s+(?:add|daal|daalo)\b/i.test(text)
  ) {
    if (!context.lastDishIds || context.lastDishIds.length === 0) {
      return {
        intent: 'CLARIFICATION_REQUIRED',
        confidence: 0.9,
        source: 'rules',
        entities,
        needsClarification: true,
        clarificationQuestion: getWhichDishClarification(lang),
        promptInjectionDetected: false,
        language: lang,
        languageSource: langResult.source,
      };
    }
    if (context.lastDishIds.length > 1) {
      return {
        intent: 'CLARIFICATION_REQUIRED',
        confidence: 0.9,
        source: 'rules',
        entities,
        needsClarification: true,
        clarificationQuestion: getMultipleDishesClarification(
          lang,
          context.lastDishIds.slice(0, 5).join(', '),
        ),
        promptInjectionDetected: false,
        language: lang,
        languageSource: langResult.source,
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
      language: lang,
      languageSource: langResult.source,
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
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Order lifecycle commands
  if (
    /\bcancel\s+(?:my\s+|the\s+)?order\b|\b(?:mera\s+)?order\s+(?:cancel|radd)\s*(?:karo|kardo|karna)?\b/i.test(
      text,
    ) ||
    /(?:मेरा\s+)?ऑर्डर\s+(?:रद्द|कैंसल|कैंसिल)\s*(?:करो|कर\s*दो|कीजिए)?/.test(text)
  ) {
    return {
      intent: 'CANCEL_ORDER',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    /\b(?:track|where\s+is|status\s+of)\s+(?:my\s+|the\s+)?order\b|\border\s+status\b/i.test(
      text,
    ) ||
    /\b(?:mera\s+)?order\s+(?:track|kahan|kaha|status)\b|\border\s+track\s+karo\b/i.test(text) ||
    /(?:मेरा\s+)?ऑर्डर\s+(?:कहाँ|कहां|ट्रैक|स्टेटस)|ऑर्डर\s+की\s+स्थिति/.test(text)
  ) {
    return {
      intent: 'TRACK_ORDER',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    /\b(?:preview|checkout|check\s*out|place\s+order\s+preview|summary\s+before\s+order|ready\s+to\s+order)\b/i.test(
      text,
    ) ||
    /\border\s+preview\b|\bmera\s+order\s+(?:dikhao|preview)\b|\bcheckout\s+kar(?:o|na)\b/i.test(
      text,
    ) ||
    /(?:मेरा\s+)?ऑर्डर\s+(?:प्रीव्यू|दिखाओ|सारांश)|चेकआउट\s*(?:करो|दिखाओ)?/.test(text)
  ) {
    return {
      intent: 'PREVIEW_ORDER',
      confidence: 0.94,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Cart commands
  if (
    /\b(?:clear|empty)\s+(?:my\s+|the\s+)?cart\b|\bcart\s+(?:khali|clear|empty)\s*(?:karo|kardo)?\b/i.test(
      text,
    ) ||
    /कार्ट\s*(?:खाली|साफ़|साफ)\s*(?:करो|कर\s*दो)?/.test(text)
  ) {
    return {
      intent: 'CLEAR_CART',
      confidence: 0.97,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    /\b(?:view|show|check|what(?:'s| is)\s+in)\s+(?:my\s+|the\s+)?cart\b|^\s*my\s+cart\s*[.?!]*$/i.test(
      text,
    ) ||
    /\b(?:mera\s+)?cart\s+(?:dikhao|dekho|mein\s+kya)\b/i.test(text) ||
    /(?:मेरा\s+)?कार्ट\s+(?:दिखाओ|देखो|में\s+क्या)/.test(text)
  ) {
    return {
      intent: 'VIEW_CART',
      confidence: 0.96,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    /\b(?:remove|delete)\b.*\bcart\b|\bremove\s+item\b|\bcart\s+se\s+(?:hatao|hata|nikalo|remove)\b/i.test(
      text,
    ) ||
    /कार्ट\s+से\s+(?:हटाओ|हटा\s*दो|निकालो)/.test(text)
  ) {
    return {
      intent: 'REMOVE_FROM_CART',
      confidence: 0.92,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    /\b(?:update|change|set)\s+(?:the\s+)?(?:quantity|qty|cart)\b|\b(?:quantity|qty)\s+(?:badlo|change|update)\b/i.test(
      text,
    ) ||
    /(?:मात्रा|क्वांटिटी)\s*(?:बदलो|अपडेट\s*करो|बढ़ाओ|घटाओ)/.test(text)
  ) {
    return {
      intent: 'UPDATE_CART',
      confidence: 0.92,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }
  if (
    (entities.dishId &&
      (/\b(?:add|put|order|get|want|daalo|daal|dalo)\b/i.test(text) ||
        /डालो|जोड़ो|ऐड/.test(text))) ||
    ((/\bcart\s+mein\s+(?:add|daal|daalo|dalo|rakho)\b/i.test(text) ||
      /कार्ट\s+में\s*(?:डालो|जोड़ो|ऐड\s*करो|रखो)/.test(text)) &&
      (Boolean(entities.dish) || Boolean(entities.dishId)))
  ) {
    return {
      intent: 'ADD_TO_CART',
      confidence: 0.95,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Menu lookup
  if (
    ((/\bmenu\b/i.test(text) || /मेनू|मेन्यू/.test(text)) &&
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
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Personal food analytics queries (strictly grounded from backend; never sent to third-party LLM)
  if (entities.analyticsTopic) {
    return {
      intent: 'ANALYTICS_QUERY',
      confidence: 0.96,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Recommendations (including contextual time/weather/season queries in EN/HI/Hinglish)
  if (
    /\brecommend|suggest|best\s+for\s+me|what\s+should\s+i\s+(?:eat|order)\b/i.test(text) ||
    /\b(?:weather|mausam)\s+ke\s+hisaab\s+se\b|\bkya\s+kha(?:un|oo|en|na\s+chahiye)\b|\bbest\s+dishes\s+batao\b/i.test(
      text,
    ) ||
    /सुझा(?:ओ|व)|क्या\s+खाऊँ|क्या\s+खाऊं|क्या\s+खाना\s+चाहिए|अच्छा\s+खाना\s+बताओ|मौसम\s+के\s+हिसाब\s+से/.test(
      text,
    )
  ) {
    return {
      intent: 'GET_RECOMMENDATIONS',
      confidence: 0.9,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  // Dish search vs Restaurant search
  if (
    entities.dish ||
    entities.dietaryPreference ||
    entities.budget !== undefined ||
    entities.spiceLevel !== undefined ||
    entities.maxDeliveryMinutes !== undefined ||
    (entities.allergens && entities.allergens.length > 0) ||
    /\b(?:dish|dishes|food|lunch|dinner|breakfast|meal|khana|khaana|biryani|dosa|paneer|curry|upma|idli|vada)\b/i.test(
      text,
    ) ||
    /खाना|डिश|नाश्ता|दोपहर\s+का\s+खाना|रात\s+का\s+खाना/.test(text)
  ) {
    const isRestQuery = /\brestaurants?\b/i.test(text) || /रेस्टोरेंट|रेस्त्रां/.test(text);
    const intent: GenieIntent = isRestQuery ? 'SEARCH_RESTAURANTS' : 'SEARCH_DISHES';
    return {
      intent,
      confidence: 0.85,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  if (
    entities.city ||
    entities.cuisine ||
    entities.restaurant ||
    /\brestaurants?|places?\s+to\s+eat|near\s+me|aas\s*paas|nearby\b/i.test(text) ||
    /रेस्टोरेंट|रेस्त्रां|आसपास|पास\s+में/.test(text)
  ) {
    return {
      intent: 'SEARCH_RESTAURANTS',
      confidence: 0.85,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  if (
    /\b(?:my\s+orders?|order\s+history|past\s+orders?|mere\s+orders?)\b/i.test(text) ||
    /मेरे\s+ऑर्डर|पिछले\s+ऑर्डर|ऑर्डर\s+हिस्ट्री/.test(text)
  ) {
    return {
      intent: 'TRACK_ORDER',
      confidence: 0.8,
      source: 'rules',
      entities,
      needsClarification: false,
      promptInjectionDetected: false,
      language: lang,
      languageSource: langResult.source,
    };
  }

  return {
    intent: 'GENERAL_QUESTION',
    confidence: 0.5,
    source: 'rules',
    entities,
    needsClarification: false,
    promptInjectionDetected: false,
    language: lang,
    languageSource: langResult.source,
  };
}
