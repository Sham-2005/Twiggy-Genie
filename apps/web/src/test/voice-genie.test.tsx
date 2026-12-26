import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResponse } from '@twiggy/shared';
import { GeniePage } from '../pages/GeniePage';
import { resolveRecognitionLocale, selectSynthesisVoice } from '../lib/voice';
import { useAuthStore } from '../stores/auth-store';
import { useGenieStore } from '../stores/genie-store';

const mockAuth: AuthResponse = {
  user: {
    id: 'u-voice-92',
    email: 'voice@twiggy.local',
    role: 'CUSTOMER',
    isActive: true,
    createdAt: '2026-12-26T00:00:00Z',
    lastLoginAt: null,
  },
  tokens: {
    accessToken: 'jwt-voice-92',
    refreshToken: 'refresh-cookie',
    tokenType: 'Bearer',
    expiresIn: '15m',
  },
};

function getUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

class FakeSpeechRecognition {
  static instances: FakeSpeechRecognition[] = [];
  lang = 'en-IN';
  continuous = false;
  interimResults = true;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onresult: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  started = false;
  stopped = false;
  aborted = false;

  constructor() {
    FakeSpeechRecognition.instances.push(this);
  }

  start() {
    this.started = true;
    this.onstart?.();
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
    this.onend?.();
  }

  emitResult(transcript: string, isFinal: boolean) {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: {
          isFinal,
          length: 1,
          0: { transcript, confidence: 0.96 },
        },
      },
    });
  }

  emitError(error: string) {
    this.onerror?.({ error });
  }
}

class FakeUtterance {
  text: string;
  lang = 'en-IN';
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function makeSseResponse(events: unknown[]): Response {
  const encoder = new TextEncoder();
  const body = events.map((ev) => `data: ${JSON.stringify(ev)}\n\n`).join('');
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(body));
        controller.close();
      },
    }),
    { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
  );
}

describe('Phase 9.2 — Voice-Enabled Genie UI', () => {
  const cancelSpy = vi.fn();
  const speakSpy = vi.fn();
  const pauseSpy = vi.fn();
  const resumeSpy = vi.fn();

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    FakeSpeechRecognition.instances = [];
    cancelSpy.mockClear();
    speakSpy.mockClear();
    pauseSpy.mockClear();
    resumeSpy.mockClear();

    useAuthStore.getState().setSession(mockAuth);
    useGenieStore.getState().reset();

    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      writable: true,
      value: {
        getVoices: () => [
          { lang: 'hi-IN', name: 'Hindi IN' },
          { lang: 'en-IN', name: 'English IN' },
          { lang: 'en-US', name: 'English US' },
        ],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        cancel: cancelSpy,
        speak: speakSpy,
        pause: pauseSpy,
        resume: resumeSpy,
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input) => {
        const url = getUrl(input);
        if (url.includes('/genie/conversations')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ success: true, data: [], timestamp: '2026-12-26T10:00:00.000Z' }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }
        if (url.endsWith('/genie/chat/stream')) {
          return Promise.resolve(
            makeSseResponse([
              { type: 'meta', conversationId: 'conv-v-1', requestId: 'req-v-1' },
              {
                type: 'done',
                response: {
                  conversationId: 'conv-v-1',
                  requestId: 'req-v-1',
                  intent: 'GET_RECOMMENDATIONS',
                  language: 'en',
                  reply: 'Try Masala Dosa (D0001) at Garden Cafe.',
                  requiresClarification: false,
                  pendingAction: null,
                  toolEvents: [],
                },
              },
            ]),
          );
        }
        return Promise.resolve(new Response('{}', { status: 404 }));
      }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    useAuthStore.getState().clearSession();
  });

  it('selects proper recognition locales and English/Hindi/Hinglish synthesis voices', () => {
    expect(resolveRecognitionLocale('auto')).toBe('en-IN');
    expect(resolveRecognitionLocale('en')).toBe('en-IN');
    expect(resolveRecognitionLocale('hinglish')).toBe('en-IN');
    expect(resolveRecognitionLocale('hi')).toBe('hi-IN');

    const voices = [
      { lang: 'en-US', name: 'US' },
      { lang: 'en-IN', name: 'IN' },
      { lang: 'hi-IN', name: 'HI' },
    ] as unknown as SpeechSynthesisVoice[];

    expect(selectSynthesisVoice(voices, 'hi').voice?.lang).toBe('hi-IN');
    expect(selectSynthesisVoice(voices, 'en').voice?.lang).toBe('en-IN');
    expect(selectSynthesisVoice(voices, 'hinglish').voice?.lang).toBe('en-IN');
    expect(selectSynthesisVoice([], 'hi').voice).toBeNull();
  });

  it('shows Mic unavailable fallback when SpeechRecognition is unsupported', async () => {
    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GeniePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Mic unavailable')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start voice input' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/not supported/i);
  });

  it('captures editable speech without auto-sending, handles errors, stops on unmount, and controls TTS playback', async () => {
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      writable: true,
      value: FakeSpeechRecognition,
    });

    const user = userEvent.setup();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GeniePage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.getByText('Mic ready')).toBeInTheDocument();

    // Switch language to Hindi -> recognition locale becomes hi-IN
    await user.selectOptions(screen.getByLabelText('Response language'), 'hi');
    await user.click(screen.getByRole('button', { name: 'Start voice input' }));

    const rec = FakeSpeechRecognition.instances[0];
    expect(rec?.lang).toBe('hi-IN');
    expect(rec?.continuous).toBe(false);

    // Emit interim + final transcript -> placed in editable box, NEVER auto-sent!
    act(() => {
      rec?.emitResult('yes', true);
    });
    const textbox = screen.getByLabelText('Message AI Genie');
    expect(textbox).toHaveValue('yes');
    // Fetch should only have been called for conversations list, NOT /chat/stream
    expect(
      vi.mocked(fetch).mock.calls.some(([u]) => getUrl(u).endsWith('/genie/chat/stream')),
    ).toBe(false);

    // Permission denied error surfaces clearly
    act(() => {
      rec?.emitError('not-allowed');
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(/permission was denied/i);

    // Edit recognized text and submit manually
    await user.clear(textbox);
    await user.type(textbox, 'Suggest breakfast options');
    await user.click(screen.getByRole('button', { name: 'Send message' }));

    expect(await screen.findByText(/Try Masala Dosa/i)).toBeInTheDocument();
    // No auto-speech on reply
    expect(speakSpy).not.toHaveBeenCalled();

    // Play, pause, resume, stop controls
    await user.click(screen.getByRole('button', { name: 'Read response aloud' }));
    await waitFor(() => {
      expect(speakSpy).toHaveBeenCalledTimes(1);
    });

    await user.click(screen.getByRole('button', { name: 'Pause speech' }));
    expect(pauseSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Resume speech' }));
    expect(resumeSpy).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Stop speech' }));
    expect(cancelSpy).toHaveBeenCalled();

    // Disabling voice replies hides Listen button
    await user.click(screen.getByRole('button', { name: 'Disable spoken responses' }));
    expect(screen.queryByRole('button', { name: 'Read response aloud' })).not.toBeInTheDocument();

    unmount();
    expect(cancelSpy).toHaveBeenCalled();
  });
});
