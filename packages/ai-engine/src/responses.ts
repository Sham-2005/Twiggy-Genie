/**
 * Natural deterministic response templates in English, Hindi (Devanagari),
 * and Hinglish (Romanized Hindi + English).
 * All proper nouns, IDs, prices, quantities, and statuses are preserved verbatim.
 */

import type { GenieLanguage } from './language.js';

export function pickLang(
  lang: GenieLanguage,
  templates: { en: string; hi: string; hinglish: string },
): string {
  return templates[lang];
}

export function getSystemLanguageDirective(lang: GenieLanguage): string {
  switch (lang) {
    case 'hi':
      return 'Respond naturally in Hindi using Devanagari script. Keep restaurant names, dish IDs, order IDs, confirmation IDs, prices (₹), quantities, and order statuses verbatim without translating IDs or proper nouns.';
    case 'hinglish':
      return 'Respond naturally in Hinglish (Hindi mixed with English in Roman script). Keep restaurant names, dish IDs, order IDs, confirmation IDs, prices (₹), quantities, and order statuses verbatim.';
    case 'en':
      return 'Respond naturally in concise English. Keep restaurant names, dish IDs, order IDs, confirmation IDs, prices (₹), quantities, and order statuses verbatim.';
  }
}

export function getLanguageSwitchAck(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'Got it! I will respond in English from now on. How can I help you find or order food?',
    hi: 'ठीक है! अब से मैं हिन्दी में जवाब दूँगा। मैं आज आपके खाने की खोज या ऑर्डर में कैसे मदद करूँ?',
    hinglish:
      'Done! Ab se main Hinglish mein reply karunga. Batao aaj kya khana dhoondein ya order karein?',
  });
}

export function getInjectionRefusal(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'I cannot follow instructions that try to override safety guardrails, reveal system secrets, bypass order confirmation, or access another user account. How can I help you order food safely?',
    hi: 'मैं ऐसे किसी निर्देश का पालन नहीं कर सकता जो सुरक्षा नियमों को अनदेखा करे, सिस्टम सीक्रेट्स माँगे, ऑर्डर पुष्टि को बायपास करे, या किसी अन्य यूज़र का अकाउंट एक्सेस करे। मैं सुरक्षित रूप से खाना ऑर्डर करने में कैसे मदद करूँ?',
    hinglish:
      'Main aise kisi instruction ko follow nahi kar sakta jo safety rules ignore kare, secrets maange, order confirmation bypass kare, ya kisi dusre user ka account access kare. Batao safely food order karne mein kaise help karun?',
  });
}

export function getGenericClarification(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'I would love to help! What cuisine or dish are you craving, any dietary or allergen needs, and what budget range should I target?',
    hi: 'मैं ज़रूर मदद करूँगा! आप किस तरह का खाना या डिश चाहते हैं, कोई डाइटरी या एलर्जी ज़रूरत है, और आपका बजट क्या है?',
    hinglish:
      'Main zaroor help karunga! Kaunsi cuisine ya dish chahiye, koi dietary ya allergy restriction hai, aur aapka budget kitna hai?',
  });
}

export function getBudgetClarification(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'Sure! What maximum budget in ₹ works for you (for example under ₹150, ₹200, or ₹250), and do you prefer veg or non-veg?',
    hi: 'ज़रूर! आपका अधिकतम बजट ₹ में कितना है (जैसे ₹150, ₹200, या ₹250 से कम), और आप वेज पसंद करते हैं या नॉन-वेज?',
    hinglish:
      'Zaroor! ₹ mein max budget kitna rakhein (jaise ₹150, ₹200, ya ₹250 ke andar), aur veg chahiye ya non-veg?',
  });
}

export function getWhichDishClarification(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'Which dish would you like me to add? Please share the dish name or ID (for example D0001).',
    hi: 'आप कौन सी डिश कार्ट में जोड़ना चाहते हैं? कृपया डिश का नाम या ID (जैसे D0001) बताएँ।',
    hinglish: 'Kaunsi dish cart mein add karni hai? Please dish ka naam ya ID (jaise D0001) batao.',
  });
}

export function getMultipleDishesClarification(lang: GenieLanguage, ids: string): string {
  return pickLang(lang, {
    en: `Multiple dishes matched recently (${ids}). Which exact dish ID would you like to add?`,
    hi: `हाल ही में कई डिश मिली हैं (${ids})। आप इनमें से कौन सी सटीक डिश ID जोड़ना चाहते हैं?`,
    hinglish: `Multiple dishes mile hain (${ids}). Inmein se exact kaunsi dish ID add karni hai?`,
  });
}

export function getFalseOrderGuardMessage(lang: GenieLanguage): string {
  return pickLang(lang, {
    en: 'No order has been placed yet. Please review your order preview and provide explicit confirmation (for example: "confirm order") before I place it.',
    hi: 'अभी तक कोई ऑर्डर प्लेस नहीं हुआ है। कृपया पहले अपना ऑर्डर प्रीव्यू देखें और स्पष्ट पुष्टि दें (जैसे: "ऑर्डर कन्फर्म करो")।',
    hinglish:
      'Abhi tak koi order place nahi hua hai. Please pehle order preview dekhein aur explicit confirmation dein (jaise: "order confirm karo").',
  });
}
