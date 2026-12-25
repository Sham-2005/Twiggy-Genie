import type { AppliedSearchFilters, VegTypeDto } from '@twiggy/shared';

const KNOWN_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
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

const KNOWN_CUISINES = [
  'South Indian',
  'North Indian',
  'Street Food',
  'Chinese',
  'Biryani',
  'Seafood',
  'Healthy',
  'Desserts',
] as const;

const ALLERGEN_EXCLUSION_PATTERNS: { pattern: RegExp; codes: string[] }[] = [
  {
    pattern: /\b(?:without|no|free of|avoid)\s+(?:any\s+)?nuts?\b/i,
    codes: ['peanut', 'tree_nut'],
  },
  { pattern: /\bnut[- ]free\b/i, codes: ['peanut', 'tree_nut'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+peanuts?\b/i, codes: ['peanut'] },
  { pattern: /\bpeanut[- ]free\b/i, codes: ['peanut'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+dairy\b/i, codes: ['dairy'] },
  { pattern: /\bdairy[- ]free\b/i, codes: ['dairy'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+gluten\b/i, codes: ['gluten'] },
  { pattern: /\bgluten[- ]free\b/i, codes: ['gluten'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+soy\b/i, codes: ['soy'] },
  { pattern: /\bsoy[- ]free\b/i, codes: ['soy'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+shellfish\b/i, codes: ['shellfish'] },
  { pattern: /\bshellfish[- ]free\b/i, codes: ['shellfish'] },
  { pattern: /\b(?:without|no|free of|avoid)\s+eggs?\b/i, codes: ['egg'] },
  { pattern: /\begg[- ]free\b/i, codes: ['egg'] },
];

const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'above',
  'all',
  'available',
  'below',
  'dishes',
  'dish',
  'egg',
  'find',
  'food',
  'for',
  'free',
  'from',
  'in',
  'is',
  'jain',
  'less',
  'me',
  'near',
  'no',
  'non',
  'nonveg',
  'not',
  'nuts',
  'nut',
  'of',
  'open',
  'or',
  'over',
  'rating',
  'ratings',
  'restaurant',
  'restaurants',
  'rs',
  'show',
  'than',
  'the',
  'under',
  'veg',
  'vegetarian',
  'with',
  'without',
  'dairy',
  'gluten',
  'peanut',
  'peanuts',
  'soy',
  'shellfish',
  'avoid',
  'inr',
]);

/**
 * Deterministic, safe query parser extracting structured database filters from
 * natural-language search queries. Never executes raw SQL or AI instructions.
 */
export function parseSearchQuery(rawQuery: string | undefined): AppliedSearchFilters {
  const query = rawQuery?.trim() ?? '';
  if (!query) {
    return {
      query: null,
      city: null,
      cuisine: null,
      vegType: null,
      jainFriendly: null,
      minRating: null,
      minPrice: null,
      maxPrice: null,
      excludeAllergens: [],
      availableOnly: false,
      keywords: [],
    };
  }

  let working = query;
  let city: string | null = null;
  let cuisine: string | null = null;
  let vegType: VegTypeDto | null = null;
  let jainFriendly: boolean | null = null;
  let minRating: number | null = null;
  let minPrice: number | null = null;
  let maxPrice: number | null = null;
  const excludeAllergens = new Set<string>();
  const availableOnly = /\b(?:available|open now|currently open)\b/i.test(query);

  // City detection (longer aliases first)
  for (const [alias, canonical] of CITY_ALIASES) {
    const regex = new RegExp(`\\b${alias}\\b`, 'i');
    if (regex.test(working)) {
      city = canonical;
      working = working.replace(regex, ' ');
      break;
    }
  }
  if (!city) {
    for (const c of KNOWN_CITIES) {
      if (new RegExp(`\\b${c}\\b`, 'i').test(query)) {
        city = c;
        break;
      }
    }
  }

  // Cuisine detection
  for (const c of KNOWN_CUISINES) {
    const regex = new RegExp(`\\b${c}\\b`, 'i');
    if (regex.test(working)) {
      cuisine = c;
      working = working.replace(regex, ' ');
      break;
    }
  }

  // Allergen exclusions
  for (const rule of ALLERGEN_EXCLUSION_PATTERNS) {
    if (rule.pattern.test(working)) {
      for (const code of rule.codes) excludeAllergens.add(code);
      working = working.replace(rule.pattern, ' ');
    }
  }

  // Dietary classification
  if (/\b(?:non[- ]?veg|non[- ]?vegetarian)\b/i.test(working)) {
    vegType = 'NONVEG';
    working = working.replace(/\b(?:non[- ]?veg|non[- ]?vegetarian)\b/gi, ' ');
  } else if (/\b(?:vegetarian|veg)\b/i.test(working)) {
    vegType = 'VEG';
    working = working.replace(/\b(?:vegetarian|veg)\b/gi, ' ');
  } else if (/\beggetarian\b/i.test(working)) {
    vegType = 'EGG';
    working = working.replace(/\beggetarian\b/gi, ' ');
  }

  if (/\bjain\b/i.test(working)) {
    jainFriendly = true;
    working = working.replace(/\bjain\b/gi, ' ');
  }

  // Price bounds (e.g. "under ₹250", "below rs 300", "above ₹150")
  const maxPriceMatch = /(?:under|below|less than|<=?)\s*(?:₹|rs\.?|inr)?\s*(\d{1,5})/i.exec(
    working,
  );
  if (maxPriceMatch?.[1]) {
    maxPrice = Number(maxPriceMatch[1]);
    working = working.replace(maxPriceMatch[0], ' ');
  }

  const minPriceMatch = /(?:price\s+)?(?:over|more than|above)\s*(?:₹|rs\.?|inr)\s*(\d{1,5})/i.exec(
    working,
  );
  if (minPriceMatch?.[1]) {
    minPrice = Number(minPriceMatch[1]);
    working = working.replace(minPriceMatch[0], ' ');
  }

  // Rating threshold (e.g. "ratings above 4", "rating >= 4.5", "above 4 stars")
  const ratingMatch =
    /(?:ratings?\s+(?:above|over|>=?)\s*|above\s+|over\s+|rated\s+)([1-5](?:\.\d+)?)(?:\s*stars?)?/i.exec(
      working,
    );
  if (ratingMatch?.[1]) {
    const val = Number(ratingMatch[1]);
    if (val >= 1 && val <= 5) {
      minRating = val;
      working = working.replace(ratingMatch[0], ' ');
    }
  }

  // Remaining meaningful keywords for name/description matching
  const tokens = working
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token) && !/^\d+$/.test(token));

  const keywords = [...new Set(tokens)].slice(0, 5);

  return {
    query,
    city,
    cuisine,
    vegType,
    jainFriendly,
    minRating,
    minPrice,
    maxPrice,
    excludeAllergens: [...excludeAllergens].sort(),
    availableOnly,
    keywords,
  };
}
