import { useCallback, useEffect, useRef, useState } from 'react';
import type { GenieLanguageDto, GenieLanguagePreferenceDto } from './api-client';
import {
  getSpeechRecognitionConstructor,
  isSpeechSynthesisSupported,
  mapSpeechRecognitionError,
  resolveRecognitionLocale,
  sanitizeTextForSpeech,
  selectSynthesisVoice,
  type SpeechRecognitionLike,
} from './voice';

export interface UseVoiceRecognitionOptions {
  languagePreference: GenieLanguagePreferenceDto;
  onFinalTranscript: (transcript: string) => void;
}

export interface UseVoiceRecognitionResult {
  supported: boolean;
  listening: boolean;
  interimTranscript: string;
  error: string | null;
  activeLocale: string;
  start: () => void;
  stop: () => void;
  clearError: () => void;
}

/**
 * Single-utterance browser speech recognition hook.
 * Never records continuously in the background and aborts cleanly on unmount/navigation.
 * Recognized text is emitted to the editable input — never auto-submitted and never bypasses checkout confirmation.
 */
export function useVoiceRecognition(
  options: UseVoiceRecognitionOptions,
): UseVoiceRecognitionResult {
  const { languagePreference, onFinalTranscript } = options;
  const supported = getSpeechRecognitionConstructor() !== null;
  const activeLocale = resolveRecognitionLocale(languagePreference);

  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const stopInternal = useCallback((abort: boolean) => {
    const rec = recognitionRef.current;
    if (!rec) return;
    recognitionRef.current = null;
    try {
      if (abort) rec.abort();
      else rec.stop();
    } catch {
      // Safe cleanup if browser already terminated recognition.
    }
    setListening(false);
    setInterimTranscript('');
  }, []);

  useEffect(() => {
    return () => {
      stopInternal(true);
    };
  }, [stopInternal]);

  const stop = useCallback(() => {
    stopInternal(false);
  }, [stopInternal]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionConstructor();
    if (!Ctor) {
      setError(
        'Voice input is not supported in this browser. Try Chrome, Edge, or Safari, or type your message.',
      );
      return;
    }

    stopInternal(true);
    setError(null);
    setInterimTranscript('');

    let recognition: SpeechRecognitionLike;
    try {
      recognition = new Ctor();
    } catch {
      setError('Unable to initialize browser voice input. Please type your message.');
      return;
    }

    recognition.lang = activeLocale;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
    };

    recognition.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const alt = res?.[0];
        if (!res || !alt?.transcript) continue;
        if (res.isFinal) {
          finalChunk += `${alt.transcript} `;
        } else {
          interim += alt.transcript;
        }
      }
      setInterimTranscript(interim.trim());
      if (finalChunk.trim().length > 0) {
        onFinalRef.current(finalChunk.trim());
      }
    };

    recognition.onerror = (event) => {
      const msg = mapSpeechRecognitionError(event.error);
      if (msg) setError(msg);
      setListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setListening(false);
      setInterimTranscript('');
      recognitionRef.current = null;
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setError('Could not start microphone recording. Check permissions and try again.');
    }
  }, [activeLocale, stopInternal]);

  return {
    supported,
    listening,
    interimTranscript,
    error,
    activeLocale,
    start,
    stop,
    clearError,
  };
}

export interface UseSpeechSynthesisResult {
  supported: boolean;
  speakingId: string | null;
  paused: boolean;
  voicesCount: number;
  statusMessage: string | null;
  speak: (id: string, text: string, lang: GenieLanguageDto | GenieLanguagePreferenceDto) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
}

/**
 * Browser-native SpeechSynthesis controller.
 * - Never auto-speaks historical messages (manual play trigger only).
 * - Cancels prior speech before starting new speech (prevents overlap).
 * - Stops immediately on unmount/navigation.
 */
export function useSpeechSynthesis(): UseSpeechSynthesisResult {
  const supported = isSpeechSynthesisSupported();
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const refreshVoices = () => {
      setVoices(synth.getVoices());
    };
    refreshVoices();
    synth.addEventListener('voiceschanged', refreshVoices);
    return () => {
      synth.removeEventListener('voiceschanged', refreshVoices);
      synth.cancel();
    };
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeakingId(null);
    setPaused(false);
  }, [supported]);

  const pause = useCallback(() => {
    if (!supported || !speakingId) return;
    window.speechSynthesis.pause();
    setPaused(true);
  }, [supported, speakingId]);

  const resume = useCallback(() => {
    if (!supported || !speakingId) return;
    window.speechSynthesis.resume();
    setPaused(false);
  }, [supported, speakingId]);

  const speak = useCallback(
    (id: string, text: string, lang: GenieLanguageDto | GenieLanguagePreferenceDto) => {
      if (!supported) {
        setStatusMessage('Voice playback is not supported in this browser.');
        return;
      }
      const clean = sanitizeTextForSpeech(text);
      if (!clean) return;

      const synth = window.speechSynthesis;
      synth.cancel(); // Always prevent overlapping utterances.
      setStatusMessage(null);

      const selected = selectSynthesisVoice(voices.length > 0 ? voices : synth.getVoices(), lang);
      const utterance = new SpeechSynthesisUtterance(clean);
      utterance.lang = selected.langTag;
      if (selected.voice) {
        utterance.voice = selected.voice;
      } else if (lang === 'hi') {
        setStatusMessage(
          'No Hindi voice is installed on this browser; using default voice fallback.',
        );
      }

      if (lang === 'hinglish') {
        setStatusMessage(
          'Using the best available browser voice for Hinglish; pronunciation may vary.',
        );
      }

      utterance.onstart = () => {
        setSpeakingId(id);
        setPaused(false);
      };
      utterance.onend = () => {
        setSpeakingId((prev) => (prev === id ? null : prev));
        setPaused(false);
      };
      utterance.onerror = () => {
        setSpeakingId((prev) => (prev === id ? null : prev));
        setPaused(false);
      };

      setSpeakingId(id);
      setPaused(false);
      synth.speak(utterance);
    },
    [supported, voices],
  );

  return {
    supported,
    speakingId,
    paused,
    voicesCount: voices.length,
    statusMessage,
    speak,
    pause,
    resume,
    stop,
  };
}
