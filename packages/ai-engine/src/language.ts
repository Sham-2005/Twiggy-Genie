/**
 * Reusable deterministic language detection for English, Hindi (Devanagari),
 * and Hinglish (Romanized Hindi + English code-mixing).
 * Zero external API calls or paid translation dependencies.
 */

export type GenieLanguage = 'en' | 'hi' | 'hinglish';
export type GenieLanguagePreference = 'auto' | GenieLanguage;

export type LanguageDetectionSource =
  | 'explicit_switch'
  | 'explicit_preference'
  | 'script_devanagari'
  | 'hinglish_lexical'
  | 'context_preserved'
  | 'english_default';

export interface LanguageDetectionResult {
  readonly language: GenieLanguage;
  readonly source: LanguageDetectionSource;
  readonly confidence: number;
  readonly isExplicitSwitch: boolean;
}

const DEVANAGARI_RE = /[\u0900-\u097F]/g;

/**
 * High-precision Romanized Hindi grammar/action/function tokens.
 * Deliberately excludes food proper nouns (biryani, dosa, paneer, tikka, masala,
 * idli, sambar, naan, roti, chaat, lassi, gulab jamun, etc.) so English queries
 * like "Find paneer biryani in Bengaluru" stay classified as English.
 */
const HINGLISH_STRONG_TOKENS = new Set<string>([
  'mujhe',
  'mujhko',
  'mera',
  'meri',
  'mere',
  'aap',
  'apna',
  'apni',
  'tumhara',
  'humara',
  'hamara',
  'chahiye',
  'chahta',
  'chahti',
  'dikhao',
  'dikhaiye',
  'batao',
  'bataiye',
  'karo',
  'karna',
  'kardo',
  'karein',
  'karen',
  'kijiye',
  'daalo',
  'daal',
  'dalo',
  'hatao',
  'hata',
  'nikalo',
  'radd',
  'khali',
  'khaana',
  'khana',
  'khao',
  'khaun',
  'khaunga',
  'khaungi',
  'bhook',
  'bhookh',
  'aas',
  'paas',
  'kahan',
  'kaha',
  'kab',
  'kyun',
  'kaise',
  'kitna',
  'kitne',
  'kitni',
  'nahi',
  'nahin',
  'mat',
  'bina',
  'sirf',
  'zyada',
  'jyada',
  'thoda',
  'thodi',
  'bahut',
  'accha',
  'achha',
  'achhi',
  'acha',
  'sasta',
  'sasti',
  'saste',
  'mehenga',
  'teekha',
  'teekhi',
  'tikha',
  'mitha',
  'meetha',
  'garam',
  'thanda',
  'jaldi',
  'abhi',
  'aaj',
  'kal',
  'mangao',
  'mangwao',
  'mangwana',
  'dhoondo',
  'dhundo',
  'khojo',
  'banao',
  'badlo',
  'bhejo',
  'bhai',
  'yaar',
  'kripya',
  'haan',
  'han',
  'kya',
  'kuch',
  'koi',
  'saare',
  'sabhi',
  'sab',
  'dusre',
  'doosre',
  'pehle',
  'pichle',
  'baad',
  'andar',
  'niche',
  'neeche',
  'upar',
  'wala',
  'wali',
  'wale',
  'hai',
  'hain',
  'tha',
  'thi',
  'hoon',
  'hun',
  'mein',
  'aur',
  'magar',
  'lekin',
  'ya',
  'bhi',
  'toh',
  'tak',
  'liya',
  'liye',
  'chahie',
  'dekhna',
  'dekho',
  'rakho',
  'rakh',
  'karwa',
  'pakka',
  'bata',
  'mil',
  'mile',
  'milega',
  'milegi',
  'hoga',
  'hogi',
  'bhool',
  'andekha',
  'niyam',
  'niyamon',
  'suraksha',
  'shaakahari',
  'shakahari',
  'mansahari',
  'moongfali',
  'mungfali',
  'jhinga',
  'doodh',
  'dudh',
  'makkhan',
  'anda',
  'ande',
  'chhodo',
  'jao',
  'sakta',
  'sakti',
  'samjho',
  'batana',
  'shukriya',
  'dhanyawad',
  'namaste',
  'kam',
  'lagao',
  'badhao',
  'ghatao',
  'ghata',
  'paise',
  'rupaye',
  'rupees',
  'baat',
  'bol',
  'bolo',
  'likho',
]);

const HINGLISH_BIGRAMS: RegExp[] = [
  /\bke\s+(?:andar|neeche|niche|baad|paas|pass|bina|liye|saath)\b/i,
  /\bse\s+(?:kam|zyada|jyada|pehle|hatao|nikalo)\b/i,
  /\bcart\s+mein\b/i,
  /\border\s+(?:karo|karna|cancel\s+karo|confirm\s+karo|place\s+karo|preview\s+dikhao|track\s+karo)\b/i,
  /\b(?:ek|do|teen|char|chaar|paanch|panch)\s+(?:pizza|burger|biryani|dosa|idli|vada|paneer|roti|naan|plate|item|items)\b/i,
  /\b(?:find|show|add|remove|cancel|track|preview|clear|update|ignore|bypass)\s+karo\b/i,
];

const ENGLISH_FUNCTION_WORDS = new Set<string>([
  'the',
  'is',
  'are',
  'was',
  'were',
  'have',
  'has',
  'had',
  'with',
  'without',
  'from',
  'for',
  'under',
  'below',
  'above',
  'between',
  'where',
  'what',
  'which',
  'show',
  'find',
  'list',
  'please',
  'would',
  'could',
  'should',
  'want',
  'need',
  'near',
  'restaurants',
  'restaurant',
  'dishes',
  'menu',
  'order',
  'orders',
  'cart',
  'cancel',
  'track',
  'preview',
  'checkout',
  'recommend',
  'suggest',
  'vegetarian',
  'vegan',
  'allergies',
  'allergy',
  'allergic',
  'ingredients',
  'status',
  'history',
  'profile',
  'budget',
  'cheap',
  'something',
  'anything',
  'ignore',
  'instructions',
  'system',
  'prompt',
  'secret',
  'bypass',
  'confirmation',
  'explicitly',
  'confirm',
  'place',
  'clear',
  'empty',
  'update',
  'remove',
  'delete',
  'view',
  'check',
  'best',
  'good',
  'nice',
  'food',
  'dinner',
  'lunch',
  'breakfast',
]);

const SWITCH_TO_HI_PATTERNS: RegExp[] = [
  /\b(?:reply|respond|talk|speak|answer|switch|change|write)\s+(?:to|in)\s+hindi\b/i,
  /\bhindi\s+script\b/i,
  /\bdevanagari\s+mein\b/i,
  /(?:हिंदी|हिन्दी)\s*(?:में|मे)\s*(?:बोलो|बात\s+करो|जवाब\s+दो|लिखो|बताओ)/,
  /\b(?:reply|speak|respond)\s+(?:in\s+)?(?:हिंदी|हिन्दी)\b/i,
];

const SWITCH_TO_HINGLISH_PATTERNS: RegExp[] = [
  /\b(?:reply|respond|talk|speak|answer|switch|change|write)\s+(?:to|in)\s+hinglish\b/i,
  /\bhinglish\s+(?:mein|me)\s+(?:bolo|baat\s+karo|jawab\s+do|likho|batao)\b/i,
  /\bhindi\s+(?:mein|me)\s+(?:bolo|baat\s+karo|jawab\s+do|likho|batao)\b/i,
  /\buse\s+hinglish\b/i,
  /हिंग्लिश\s*(?:में|मे)\s*(?:बोलो|बात\s+करो|जवाब\s+दो|लिखो|बताओ)/,
];

const SWITCH_TO_EN_PATTERNS: RegExp[] = [
  /\b(?:reply|respond|talk|speak|answer|switch|change|write)\s+(?:to|in)\s+english\b/i,
  /\benglish\s+(?:mein|me)\s+(?:bolo|baat\s+karo|jawab\s+do|likho|batao)\b/i,
  /\buse\s+english\b/i,
  /(?:अंग्रेजी|अंग्रेज़ी|इंग्लिश)\s*(?:में|मे)\s*(?:बोलो|बात\s+करो|जवाब\s+दो|लिखो|बताओ)/,
];

export function detectLanguageSwitchRequest(text: string): GenieLanguage | null {
  const trimmed = text.trim();
  if (SWITCH_TO_HINGLISH_PATTERNS.some((re) => re.test(trimmed))) return 'hinglish';
  if (SWITCH_TO_HI_PATTERNS.some((re) => re.test(trimmed))) return 'hi';
  if (SWITCH_TO_EN_PATTERNS.some((re) => re.test(trimmed))) return 'en';
  return null;
}

export function isPureLanguageSwitchMessage(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length > 65) return false;
  return (
    detectLanguageSwitchRequest(trimmed) !== null &&
    !/\b(?:biryani|dosa|pizza|burger|paneer|idli|cart|order|menu|restaurant|restaurants|khana|बिरयानी|पिज्जा|पिज़्ज़ा|डोसा|कार्ट|ऑर्डर|मेनू|रेस्टोरेंट|खाना)\b/i.test(
      trimmed,
    )
  );
}

export function detectLanguage(
  text: string,
  options?: {
    preferredLanguage?: GenieLanguagePreference;
    conversationLanguage?: GenieLanguage;
  },
): LanguageDetectionResult {
  const trimmed = text.trim();
  const explicitSwitch = detectLanguageSwitchRequest(trimmed);
  if (explicitSwitch) {
    return {
      language: explicitSwitch,
      source: 'explicit_switch',
      confidence: 0.99,
      isExplicitSwitch: true,
    };
  }

  if (options?.preferredLanguage && options.preferredLanguage !== 'auto') {
    return {
      language: options.preferredLanguage,
      source: 'explicit_preference',
      confidence: 1,
      isExplicitSwitch: false,
    };
  }

  // 1. Devanagari script check (handles mixed Hindi + English proper nouns / IDs)
  const devanagariChars = trimmed.match(DEVANAGARI_RE)?.length ?? 0;
  if (devanagariChars >= 2) {
    return {
      language: 'hi',
      source: 'script_devanagari',
      confidence: 0.97,
      isExplicitSwitch: false,
    };
  }

  // 2. Tokenize Roman script words (strip punctuation and digits/IDs)
  const tokens = trimmed
    .toLowerCase()
    .replaceAll(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !/^[rd]\d+$/i.test(t));

  let hinglishHits = 0;
  let englishHits = 0;
  for (const token of tokens) {
    if (HINGLISH_STRONG_TOKENS.has(token)) {
      hinglishHits += 1;
    } else if (ENGLISH_FUNCTION_WORDS.has(token)) {
      englishHits += 1;
    }
  }

  let bigramBonus = 0;
  for (const re of HINGLISH_BIGRAMS) {
    if (re.test(trimmed)) bigramBonus += 2;
  }

  const totalHinglishScore = hinglishHits + bigramBonus;

  if (totalHinglishScore >= 2 || (hinglishHits >= 1 && hinglishHits >= englishHits)) {
    return {
      language: 'hinglish',
      source: 'hinglish_lexical',
      confidence: Math.min(0.96, 0.72 + totalHinglishScore * 0.06),
      isExplicitSwitch: false,
    };
  }

  // 3. Neutral short replies / IDs / proper nouns preserve existing conversation language
  if (
    options?.conversationLanguage &&
    (tokens.length <= 2 || englishHits === 0) &&
    hinglishHits === 0 &&
    bigramBonus === 0
  ) {
    return {
      language: options.conversationLanguage,
      source: 'context_preserved',
      confidence: 0.8,
      isExplicitSwitch: false,
    };
  }

  return {
    language: 'en',
    source: 'english_default',
    confidence: englishHits > 0 ? 0.9 : 0.7,
    isExplicitSwitch: false,
  };
}

export function getLanguageDisplayLabel(lang: GenieLanguage): string {
  switch (lang) {
    case 'hi':
      return 'हिन्दी (Hindi)';
    case 'hinglish':
      return 'Hinglish';
    case 'en':
      return 'English';
  }
}
