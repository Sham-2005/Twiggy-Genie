import { create } from 'zustand';
import type { GenieLanguagePreferenceDto } from '../lib/api-client';
import { registerOnLogoutReset } from './auth-store';

interface GenieState {
  activeConversationId: string | null;
  draftMessage: string;
  isStreaming: boolean;
  preferredLanguage: GenieLanguagePreferenceDto;
  voiceResponsesEnabled: boolean;
  setActiveConversationId: (id: string | null) => void;
  setDraftMessage: (message: string) => void;
  setStreaming: (streaming: boolean) => void;
  setPreferredLanguage: (lang: GenieLanguagePreferenceDto) => void;
  setVoiceResponsesEnabled: (enabled: boolean) => void;
  reset: () => void;
}

export const useGenieStore = create<GenieState>((set) => ({
  activeConversationId: null,
  draftMessage: '',
  isStreaming: false,
  preferredLanguage: 'auto',
  voiceResponsesEnabled: true,
  setActiveConversationId: (activeConversationId) => {
    set({ activeConversationId });
  },
  setDraftMessage: (draftMessage) => {
    set({ draftMessage });
  },
  setStreaming: (isStreaming) => {
    set({ isStreaming });
  },
  setPreferredLanguage: (preferredLanguage) => {
    set({ preferredLanguage });
  },
  setVoiceResponsesEnabled: (voiceResponsesEnabled) => {
    set({ voiceResponsesEnabled });
  },
  reset: () => {
    set({
      activeConversationId: null,
      draftMessage: '',
      isStreaming: false,
      preferredLanguage: 'auto',
      voiceResponsesEnabled: true,
    });
  },
}));

registerOnLogoutReset(() => {
  useGenieStore.getState().reset();
});
