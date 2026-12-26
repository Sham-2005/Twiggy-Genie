/**
 * Browser-native Web Speech API helpers (SpeechRecognition + SpeechSynthesis).
 * Zero paid APIs, zero external network calls, graceful fallbacks for unsupported browsers.
 */

import type { GenieLanguageDto, GenieLanguagePreferenceDto } from './api-client';

export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithSpeech;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Selects the BCP-47 speech recognition locale based on the active Genie language preference.
 * Hinglish uses en-IN because mixed Roman Hindi + English transcribes more reliably with Indian English models.
 */
export function resolveRecognitionLocale(preference: GenieLanguagePreferenceDto): string {
  switch (preference) {
    case 'hi':
      return 'hi-IN';
    case 'en':
    case 'hinglish':
    case 'auto':
      return 'en-IN';
  }
}

export interface SelectedSynthesisVoice {
  readonly voice: SpeechSynthesisVoice | null;
  readonly langTag: string;
  readonly isExactLanguageMatch: boolean;
}

/**
 * Chooses the best installed browser synthesis voice for EN, HI, or Hinglish.
 * For Hinglish, uses the best available en-IN / hi-IN / en voice without claiming perfect pronunciation.
 */
export function selectSynthesisVoice(
  voices: readonly SpeechSynthesisVoice[],
  language: GenieLanguageDto | GenieLanguagePreferenceDto,
): SelectedSynthesisVoice {
  const byLower = voices.map((v) => ({ voice: v, tag: v.lang.toLowerCase() }));

  const findExact = (prefix: string): SpeechSynthesisVoice | null =>
    byLower.find((v) => v.tag === prefix)?.voice ?? null;
  const findPrefix = (prefix: string): SpeechSynthesisVoice | null =>
    byLower.find((v) => v.tag.startsWith(prefix))?.voice ?? null;

  if (language === 'hi') {
    const exact = findExact('hi-in');
    if (exact) return { voice: exact, langTag: exact.lang, isExactLanguageMatch: true };
    const partial = findPrefix('hi');
    if (partial) return { voice: partial, langTag: partial.lang, isExactLanguageMatch: true };
    return { voice: null, langTag: 'hi-IN', isExactLanguageMatch: false };
  }

  if (language === 'hinglish') {
    const enIn = findExact('en-in') ?? findPrefix('en-in');
    if (enIn) return { voice: enIn, langTag: enIn.lang, isExactLanguageMatch: true };
    const hiIn = findExact('hi-in') ?? findPrefix('hi');
    if (hiIn) return { voice: hiIn, langTag: hiIn.lang, isExactLanguageMatch: false };
    const anyEn = findPrefix('en');
    if (anyEn) return { voice: anyEn, langTag: anyEn.lang, isExactLanguageMatch: false };
    return { voice: null, langTag: 'en-IN', isExactLanguageMatch: false };
  }

  const enIn = findExact('en-in');
  if (enIn) return { voice: enIn, langTag: enIn.lang, isExactLanguageMatch: true };
  const enGb = findExact('en-gb');
  if (enGb) return { voice: enGb, langTag: enGb.lang, isExactLanguageMatch: true };
  const enUs = findExact('en-us');
  if (enUs) return { voice: enUs, langTag: enUs.lang, isExactLanguageMatch: true };
  const anyEn = findPrefix('en');
  if (anyEn) return { voice: anyEn, langTag: anyEn.lang, isExactLanguageMatch: true };
  return { voice: null, langTag: 'en-IN', isExactLanguageMatch: false };
}

export function mapSpeechRecognitionError(errorCode: string): string {
  switch (errorCode) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied. Allow mic access in your browser settings or type your message.';
    case 'no-speech':
      return 'No speech was detected. Tap the microphone and try speaking again.';
    case 'audio-capture':
      return 'No working microphone was detected on this device.';
    case 'network':
      return 'Speech recognition failed due to a network issue. Please try again or type instead.';
    case 'language-not-supported':
      return 'Your browser does not support speech recognition for the selected language.';
    case 'aborted':
      return '';
    default:
      return 'Voice input could not complete. You can try again or type your message.';
  }
}

export function sanitizeTextForSpeech(text: string): string {
  return text
    .replaceAll(/[`*_#>]+/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}
