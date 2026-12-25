import { create } from 'zustand';
import { registerOnLogoutReset } from './auth-store';

interface GenieState {
  activeConversationId: string | null;
  draftMessage: string;
  isStreaming: boolean;
  setActiveConversationId: (id: string | null) => void;
  setDraftMessage: (message: string) => void;
  setStreaming: (streaming: boolean) => void;
  reset: () => void;
}

export const useGenieStore = create<GenieState>((set) => ({
  activeConversationId: null,
  draftMessage: '',
  isStreaming: false,
  setActiveConversationId: (activeConversationId) => {
    set({ activeConversationId });
  },
  setDraftMessage: (draftMessage) => {
    set({ draftMessage });
  },
  setStreaming: (isStreaming) => {
    set({ isStreaming });
  },
  reset: () => {
    set({ activeConversationId: null, draftMessage: '', isStreaming: false });
  },
}));

registerOnLogoutReset(() => {
  useGenieStore.getState().reset();
});
