import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  PanelLeft,
  Pause,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  ApiClientError,
  genieApi,
  type ConversationDetailDto,
  type GenieLanguageDto,
  type GenieLanguagePreferenceDto,
  type GeniePendingActionDto,
  type GenieStructuredDataDto,
  type GenieToolEventDto,
} from '../lib/api-client';
import {
  CART_MUTATING_TOOLS,
  GENIE_SUGGESTED_PROMPTS,
  ORDER_MUTATING_TOOLS,
  formatMessageTime,
  getGenieToolLabel,
  parseGenieStructuredData,
} from '../lib/genie-helpers';
import { CART_QUERY_KEY } from '../lib/use-cart';
import { useSpeechSynthesis, useVoiceRecognition } from '../lib/use-voice-genie';
import { cn } from '../lib/cn';
import { useGenieStore } from '../stores/genie-store';
import { useUiStore } from '../stores/ui-store';
import { GenieCommerceCards } from '../components/domain/GenieCommerceCards';
import { Badge, Button, EmptyState, ErrorState, LoadingSpinner } from '../components/ui/primitives';
import { Drawer } from '../components/ui/overlays';

interface ChatBubble {
  id: string;
  role: 'USER' | 'ASSISTANT';
  content: string;
  createdAt: string;
  intent?: string | undefined;
  language?: GenieLanguageDto | undefined;
  toolEvents: GenieToolEventDto[];
  pendingAction?: GeniePendingActionDto | null | undefined;
  untrustedDataNotice?: string | undefined;
  structuredData?: GenieStructuredDataDto | undefined;
  errorMessage?: string | undefined;
  isStreaming?: boolean | undefined;
}

function asGenieLanguage(raw: unknown): GenieLanguageDto | undefined {
  if (raw === 'en' || raw === 'hi' || raw === 'hinglish') return raw;
  return undefined;
}

function formatLanguageBadge(lang: GenieLanguageDto): string {
  switch (lang) {
    case 'hi':
      return 'हिन्दी';
    case 'hinglish':
      return 'Hinglish';
    case 'en':
      return 'EN';
  }
}

function mapServerMessages(detail: ConversationDetailDto): ChatBubble[] {
  const mapped: ChatBubble[] = [];
  for (const m of detail.messages) {
    if (m.role !== 'USER' && m.role !== 'ASSISTANT') continue;
    const meta = m.metadata ?? {};
    const rawToolCalls = Array.isArray(meta.toolCalls) ? meta.toolCalls : [];
    const toolEvents: GenieToolEventDto[] = rawToolCalls
      .filter((t): t is string => typeof t === 'string')
      .map((tool) => ({ tool, status: 'completed' }));
    const structuredData = parseGenieStructuredData(meta.structuredData);
    const language = asGenieLanguage(meta.language);
    mapped.push({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt,
      intent: typeof meta.intent === 'string' ? meta.intent : undefined,
      ...(language ? { language } : {}),
      toolEvents,
      ...(structuredData ? { structuredData } : {}),
    });
  }
  return mapped;
}

function ToolActivityList({ events }: { events: GenieToolEventDto[] }) {
  if (events.length === 0) return null;
  return (
    <ul aria-label="Tool activity" className="mt-2.5 space-y-1.5">
      {events.map((ev, idx) => (
        <li
          key={`${ev.tool}-${idx}`}
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-[11px]',
            ev.status === 'failed'
              ? 'border-danger/30 bg-danger-soft text-danger'
              : ev.status === 'completed'
                ? 'border-border bg-bg text-ink-muted'
                : 'border-primary/20 bg-primary-light text-primary',
          )}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {ev.status === 'started' ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : ev.status === 'completed' ? (
              <CheckCircle2 className="h-3 w-3 text-success" aria-hidden="true" />
            ) : (
              <XCircle className="h-3 w-3 text-danger" aria-hidden="true" />
            )}
            <Wrench className="h-3 w-3 opacity-70" aria-hidden="true" />
            {getGenieToolLabel(ev.tool)}
          </span>
          <span className="text-[10px] opacity-80">
            {ev.status === 'failed'
              ? (ev.errorCategory ?? 'Failed')
              : ev.durationMs !== undefined
                ? `${ev.durationMs}ms`
                : ev.status}
          </span>
        </li>
      ))}
    </ul>
  );
}

function PendingActionNotice({ action }: { action: GeniePendingActionDto }) {
  const isCheckout =
    action.type === 'ORDER_CONFIRMATION' || action.type === 'HIGH_VALUE_CONFIRMATION';
  const isCart = action.type === 'CART_REPLACEMENT';

  return (
    <div
      role="note"
      className="mt-3 space-y-2 rounded-xl border border-warning/35 bg-warning-soft p-3 text-xs text-warning"
    >
      <div className="flex items-start gap-2">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">
            {action.type === 'HIGH_VALUE_CONFIRMATION'
              ? 'High-value confirmation required'
              : action.type === 'ORDER_CONFIRMATION'
                ? 'Explicit checkout confirmation required'
                : action.type === 'CART_REPLACEMENT'
                  ? 'Cart replacement confirmation required'
                  : 'Clarification needed'}
          </p>
          <p>{action.message}</p>
        </div>
      </div>

      {isCheckout ? (
        <div className="pl-6">
          <Link
            to="/checkout"
            className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[11px] font-semibold text-white hover:bg-primary-hover"
          >
            Continue to checkout confirmation
          </Link>
        </div>
      ) : isCart ? (
        <div className="pl-6">
          <Link
            to="/cart"
            className="inline-flex h-8 items-center rounded-lg bg-primary px-3 text-[11px] font-semibold text-white hover:bg-primary-hover"
          >
            Review your cart
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function GeniePage() {
  const queryClient = useQueryClient();
  const pushToast = useUiStore((s) => s.pushToast);

  const activeConversationId = useGenieStore((s) => s.activeConversationId);
  const setActiveConversationId = useGenieStore((s) => s.setActiveConversationId);
  const draftMessage = useGenieStore((s) => s.draftMessage);
  const setDraftMessage = useGenieStore((s) => s.setDraftMessage);
  const isStreaming = useGenieStore((s) => s.isStreaming);
  const setStreaming = useGenieStore((s) => s.setStreaming);
  const preferredLanguage = useGenieStore((s) => s.preferredLanguage);
  const setPreferredLanguage = useGenieStore((s) => s.setPreferredLanguage);
  const voiceResponsesEnabled = useGenieStore((s) => s.voiceResponsesEnabled);
  const setVoiceResponsesEnabled = useGenieStore((s) => s.setVoiceResponsesEnabled);

  const tts = useSpeechSynthesis();
  const voice = useVoiceRecognition({
    languagePreference: preferredLanguage,
    onFinalTranscript: (transcript) => {
      const current = useGenieStore.getState().draftMessage;
      const merged = current.trim().length > 0 ? `${current.trim()} ${transcript}` : transcript;
      setDraftMessage(merged.slice(0, 2000));
    },
  });

  const [messages, setMessages] = useState<ChatBubble[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [sidebarDrawerOpen, setSidebarDrawerOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const skipNextHydrateRef = useRef<string | null>(null);

  const conversationsQuery = useQuery({
    queryKey: ['genie-conversations'],
    queryFn: ({ signal }) => genieApi.listConversations(20, signal),
    staleTime: 30_000,
  });

  const conversationDetailQuery = useQuery({
    queryKey: ['genie-conversation', activeConversationId],
    enabled: Boolean(activeConversationId) && skipNextHydrateRef.current !== activeConversationId,
    queryFn: ({ signal }) => genieApi.getConversation(activeConversationId ?? '', signal),
    retry: false,
  });

  // Hydrate server messages when switching to an existing conversation.
  useEffect(() => {
    if (!activeConversationId) {
      return;
    }
    if (skipNextHydrateRef.current === activeConversationId) {
      return;
    }
    if (conversationDetailQuery.data?.id === activeConversationId) {
      setMessages(mapServerMessages(conversationDetailQuery.data));
      setChatError(null);
    }
  }, [activeConversationId, conversationDetailQuery.data]);

  // Recover cleanly if a stored conversationId no longer exists (404 / expired).
  useEffect(() => {
    if (conversationDetailQuery.isError && activeConversationId) {
      const msg =
        conversationDetailQuery.error instanceof ApiClientError
          ? conversationDetailQuery.error.message
          : 'Unable to load this conversation.';
      setChatError(msg);
      if (
        conversationDetailQuery.error instanceof ApiClientError &&
        conversationDetailQuery.error.status === 404
      ) {
        setActiveConversationId(null);
        setMessages([]);
      }
    }
  }, [
    conversationDetailQuery.isError,
    conversationDetailQuery.error,
    activeConversationId,
    setActiveConversationId,
  ]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      setStreaming(false);
    };
  }, [setStreaming]);

  const deleteConvMutation = useMutation({
    mutationFn: (id: string) => genieApi.deleteConversation(id),
    onSuccess: (_res, deletedId) => {
      void queryClient.invalidateQueries({ queryKey: ['genie-conversations'] });
      if (activeConversationId === deletedId) {
        skipNextHydrateRef.current = null;
        setActiveConversationId(null);
        setMessages([]);
      }
      pushToast({ title: 'Conversation deleted', variant: 'info' });
    },
    onError: (err) => {
      pushToast({
        title: 'Could not delete conversation',
        description: err instanceof ApiClientError ? err.message : 'Please try again.',
        variant: 'error',
      });
    },
  });

  const handleStopStream = () => {
    abortRef.current?.abort();
  };

  const handleToggleVoiceReplies = () => {
    if (voiceResponsesEnabled) {
      tts.stop();
      setVoiceResponsesEnabled(false);
    } else {
      setVoiceResponsesEnabled(true);
    }
  };

  const handleMicToggle = () => {
    if (voice.listening) {
      voice.stop();
    } else {
      tts.stop();
      voice.start();
    }
  };

  const handleNewConversation = () => {
    abortRef.current?.abort();
    voice.stop();
    tts.stop();
    skipNextHydrateRef.current = null;
    setActiveConversationId(null);
    setMessages([]);
    setChatError(null);
    setStreaming(false);
    setSidebarDrawerOpen(false);
  };

  const handleSelectConversation = (id: string) => {
    if (id === activeConversationId) {
      setSidebarDrawerOpen(false);
      return;
    }
    abortRef.current?.abort();
    voice.stop();
    tts.stop();
    skipNextHydrateRef.current = null;
    setChatError(null);
    setStreaming(false);
    setActiveConversationId(id);
    setSidebarDrawerOpen(false);
  };

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sendingRef.current || isStreaming) return;

    sendingRef.current = true;
    voice.stop();
    tts.stop();
    setStreaming(true);
    setChatError(null);
    setDraftMessage('');

    const nowIso = new Date().toISOString();
    const userBubbleId = `user-${Date.now()}`;
    const assistantBubbleId = `assistant-${Date.now()}`;

    setMessages((prev) => [
      ...prev,
      { id: userBubbleId, role: 'USER', content: text, createdAt: nowIso, toolEvents: [] },
      {
        id: assistantBubbleId,
        role: 'ASSISTANT',
        content: '',
        createdAt: nowIso,
        toolEvents: [],
        isStreaming: true,
      },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;

    const mutationFlags = { cart: false, order: false };

    const patchAssistant = (updater: (bubble: ChatBubble) => ChatBubble) => {
      setMessages((prev) => prev.map((b) => (b.id === assistantBubbleId ? updater(b) : b)));
    };

    try {
      await genieApi.streamChat(
        {
          message: text,
          ...(activeConversationId ? { conversationId: activeConversationId } : {}),
          ...(preferredLanguage !== 'auto' ? { preferredLanguage } : {}),
        },
        (event) => {
          switch (event.type) {
            case 'meta': {
              if (!activeConversationId || activeConversationId !== event.conversationId) {
                skipNextHydrateRef.current = event.conversationId;
                setActiveConversationId(event.conversationId);
              }
              break;
            }
            case 'intent': {
              patchAssistant((b) => ({
                ...b,
                intent: event.intent,
                ...(event.language ? { language: event.language } : {}),
              }));
              break;
            }
            case 'tool_start': {
              patchAssistant((b) => ({
                ...b,
                toolEvents: [...b.toolEvents, { tool: event.tool, status: 'started' }],
              }));
              break;
            }
            case 'tool_end': {
              if (event.status === 'completed') {
                if (CART_MUTATING_TOOLS.has(event.tool)) mutationFlags.cart = true;
                if (ORDER_MUTATING_TOOLS.has(event.tool)) {
                  mutationFlags.order = true;
                  mutationFlags.cart = true;
                }
              }
              patchAssistant((b) => {
                const next = [...b.toolEvents];
                let idx = -1;
                for (let i = next.length - 1; i >= 0; i -= 1) {
                  if (next[i]?.tool === event.tool && next[i]?.status === 'started') {
                    idx = i;
                    break;
                  }
                }
                const resolved: GenieToolEventDto = {
                  tool: event.tool,
                  status: event.status,
                  durationMs: event.durationMs,
                  ...(event.errorCategory ? { errorCategory: event.errorCategory } : {}),
                };
                if (idx >= 0) next[idx] = resolved;
                else next.push(resolved);
                return { ...b, toolEvents: next };
              });
              break;
            }
            case 'delta': {
              patchAssistant((b) => ({ ...b, content: `${b.content}${event.text}` }));
              break;
            }
            case 'error': {
              setChatError(event.message);
              patchAssistant((b) => ({
                ...b,
                isStreaming: false,
                errorMessage: event.message,
              }));
              break;
            }
            case 'done': {
              const resp = event.response;
              for (const ev of resp.toolEvents) {
                if (ev.status === 'completed') {
                  if (CART_MUTATING_TOOLS.has(ev.tool)) mutationFlags.cart = true;
                  if (ORDER_MUTATING_TOOLS.has(ev.tool)) {
                    mutationFlags.order = true;
                    mutationFlags.cart = true;
                  }
                }
              }
              const validatedStructured = parseGenieStructuredData(resp.structuredData);
              patchAssistant((b) => ({
                ...b,
                content: resp.reply || b.content,
                intent: resp.intent,
                ...(resp.language ? { language: resp.language } : {}),
                toolEvents: resp.toolEvents.length > 0 ? [...resp.toolEvents] : b.toolEvents,
                pendingAction: resp.pendingAction,
                untrustedDataNotice: resp.untrustedDataNotice,
                ...(validatedStructured ? { structuredData: validatedStructured } : {}),
                isStreaming: false,
              }));
              void queryClient.invalidateQueries({ queryKey: ['genie-conversations'] });
              break;
            }
          }
        },
        controller.signal,
      );
    } catch (err) {
      const isCancelled = err instanceof ApiClientError && err.code === 'REQUEST_CANCELLED';
      if (isCancelled) {
        patchAssistant((b) => ({
          ...b,
          isStreaming: false,
          content: b.content || 'Response stopped.',
        }));
      } else {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Unable to complete AI Genie response. Please try again.';
        setChatError(message);
        patchAssistant((b) => ({
          ...b,
          isStreaming: false,
          errorMessage: message,
        }));
      }
    } finally {
      sendingRef.current = false;
      abortRef.current = null;
      setStreaming(false);
      if (mutationFlags.cart) {
        void queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      }
      if (mutationFlags.order) {
        void queryClient.invalidateQueries({ queryKey: ['orders'] });
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(draftMessage);
    }
  };

  const conversationListContent = (
    <div className="flex h-full flex-col gap-3">
      <Button
        size="sm"
        className="w-full"
        leftIcon={<MessageSquarePlus className="h-4 w-4" aria-hidden="true" />}
        onClick={handleNewConversation}
      >
        New conversation
      </Button>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {conversationsQuery.isLoading ? (
          <div className="py-6 text-center">
            <LoadingSpinner label="Loading chats…" />
          </div>
        ) : conversationsQuery.isError ? (
          <p className="rounded-xl bg-danger-soft p-3 text-xs text-danger">
            Unable to load previous conversations.
          </p>
        ) : (conversationsQuery.data?.length ?? 0) === 0 ? (
          <p className="p-3 text-xs text-ink-subtle">No previous conversations yet.</p>
        ) : (
          conversationsQuery.data?.map((conv) => {
            const active = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                className={cn(
                  'group flex items-center justify-between gap-1 rounded-xl border px-2.5 py-2 text-xs transition-colors',
                  active
                    ? 'border-primary bg-primary-light text-primary'
                    : 'border-transparent hover:bg-surface-muted',
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    handleSelectConversation(conv.id);
                  }}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                >
                  <p className="truncate font-medium text-ink">
                    {conv.title ?? 'Untitled conversation'}
                  </p>
                  <p className="text-[10px] text-ink-subtle">{conv.messageCount} messages</p>
                </button>
                <button
                  type="button"
                  aria-label={`Delete conversation ${conv.title ?? conv.id}`}
                  disabled={deleteConvMutation.isPending}
                  onClick={() => {
                    deleteConvMutation.mutate(conv.id);
                  }}
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-subtle hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[460px] gap-5 lg:h-[calc(100vh-8rem)] lg:min-h-[540px]">
      {/* Desktop Conversation Sidebar */}
      <aside
        aria-label="Conversation history"
        className="hidden w-64 shrink-0 flex-col rounded-3xl border border-border bg-surface p-4 shadow-[var(--shadow-card)] lg:flex"
      >
        {conversationListContent}
      </aside>

      {/* Main Chat Panel */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-3xl border border-border bg-surface shadow-[var(--shadow-card)]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-surface px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open conversations"
              onClick={() => {
                setSidebarDrawerOpen(true);
              }}
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-border text-ink-muted hover:bg-surface-muted lg:hidden"
            >
              <PanelLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-secondary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-base font-bold text-ink">AI Genie</h1>
              <p className="text-[11px] text-ink-muted">
                Connected to live MCP tools · Orders always require explicit checkout
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={voice.supported ? 'success' : 'neutral'}>
              {voice.supported ? (
                <>
                  <Mic className="mr-1 h-3 w-3" aria-hidden="true" />
                  Mic ready
                </>
              ) : (
                <>
                  <MicOff className="mr-1 h-3 w-3" aria-hidden="true" />
                  Mic unavailable
                </>
              )}
            </Badge>
            {tts.supported ? (
              <button
                type="button"
                aria-label={
                  voiceResponsesEnabled ? 'Disable spoken responses' : 'Enable spoken responses'
                }
                aria-pressed={voiceResponsesEnabled}
                onClick={handleToggleVoiceReplies}
                className={cn(
                  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors',
                  voiceResponsesEnabled
                    ? 'border-primary/30 bg-primary-light text-primary'
                    : 'border-border-strong bg-bg text-ink-muted hover:bg-surface-muted',
                )}
              >
                {voiceResponsesEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {voiceResponsesEnabled ? 'Voice on' : 'Voice off'}
                </span>
              </button>
            ) : null}
            <label htmlFor="genie-language" className="sr-only">
              Response language
            </label>
            <select
              id="genie-language"
              aria-label="Response language"
              value={preferredLanguage}
              onChange={(e) => {
                setPreferredLanguage(e.target.value as GenieLanguagePreferenceDto);
              }}
              className="h-9 rounded-xl border border-border-strong bg-bg px-2.5 text-xs font-medium text-ink focus:border-primary focus:outline-none"
            >
              <option value="auto">Auto (EN / हिं / Hinglish)</option>
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="hinglish">Hinglish</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={handleNewConversation}
              leftIcon={<MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              New chat
            </Button>
          </div>
        </header>

        {chatError ? (
          <div className="border-b border-border px-5 py-3">
            <ErrorState title="AI Genie error" message={chatError} />
            <p className="mt-2 text-center text-[11px] text-ink-muted">
              Before retrying a request that modifies items, please verify your{' '}
              <Link to="/cart" className="font-semibold text-primary hover:underline">
                cart
              </Link>{' '}
              or{' '}
              <Link to="/orders" className="font-semibold text-primary hover:underline">
                orders
              </Link>
              .
            </p>
          </div>
        ) : null}

        <div
          className="flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5"
          aria-live="polite"
        >
          {conversationDetailQuery.isLoading && activeConversationId ? (
            <div className="flex h-full items-center justify-center">
              <LoadingSpinner label="Loading conversation…" />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-xl flex-col items-center justify-center gap-6 py-8 text-center">
              <EmptyState
                title="How can AI Genie help you eat today?"
                description="Ask about vegetarian dishes, budgets, restaurants, menus, cart items, or order status. Orders are never placed without your explicit confirmation on Checkout."
              />
              <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {GENIE_SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => {
                      void sendMessage(prompt);
                    }}
                    className="cursor-pointer rounded-2xl border border-border-strong bg-bg px-4 py-3 text-left text-xs font-medium text-ink transition-colors hover:border-primary hover:bg-primary-light hover:text-primary"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={cn('flex gap-3', msg.role === 'USER' ? 'justify-end' : 'justify-start')}
              >
                {msg.role === 'ASSISTANT' ? (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-primary text-secondary">
                    <Bot className="h-4 w-4" aria-hidden="true" />
                  </div>
                ) : null}

                <div
                  className={cn(
                    'min-w-0 rounded-2xl px-3.5 py-2.5 text-sm break-words sm:px-4 sm:py-3',
                    msg.role === 'USER'
                      ? 'max-w-[85%] bg-primary text-white sm:max-w-[75%]'
                      : msg.structuredData
                        ? 'w-full max-w-[95%] border border-border bg-bg text-ink sm:max-w-[88%]'
                        : 'max-w-[85%] border border-border bg-bg text-ink sm:max-w-[75%]',
                  )}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[10px] opacity-75">
                    <span className="font-semibold">
                      {msg.role === 'USER' ? 'You' : 'AI Genie'}
                    </span>
                    {msg.intent && msg.role === 'ASSISTANT' ? (
                      <Badge variant="lime">{msg.intent.replaceAll('_', ' ')}</Badge>
                    ) : null}
                    {msg.language && msg.role === 'ASSISTANT' ? (
                      <Badge variant="neutral">{formatLanguageBadge(msg.language)}</Badge>
                    ) : null}
                    {msg.createdAt ? <span>{formatMessageTime(msg.createdAt)}</span> : null}
                    {msg.role === 'ASSISTANT' &&
                    msg.content &&
                    !msg.isStreaming &&
                    tts.supported &&
                    voiceResponsesEnabled ? (
                      <span className="ml-auto inline-flex items-center gap-1">
                        {tts.speakingId === msg.id ? (
                          <>
                            <button
                              type="button"
                              aria-label={tts.paused ? 'Resume speech' : 'Pause speech'}
                              onClick={() => {
                                if (tts.paused) tts.resume();
                                else tts.pause();
                              }}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-border-strong bg-surface text-primary hover:bg-primary-light"
                            >
                              {tts.paused ? (
                                <Play className="h-3 w-3" aria-hidden="true" />
                              ) : (
                                <Pause className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label="Stop speech"
                              onClick={tts.stop}
                              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-danger/30 bg-danger-soft text-danger hover:opacity-90"
                            >
                              <Square className="h-2.5 w-2.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-label="Read response aloud"
                            onClick={() => {
                              tts.speak(msg.id, msg.content, msg.language ?? preferredLanguage);
                            }}
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-1.5 text-[10px] font-medium text-ink-muted hover:border-primary hover:text-primary"
                          >
                            <Play className="h-2.5 w-2.5" aria-hidden="true" />
                            Listen
                          </button>
                        )}
                      </span>
                    ) : null}
                  </div>

                  {msg.content ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : msg.isStreaming ? (
                    <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      Thinking…
                    </p>
                  ) : null}

                  <ToolActivityList events={msg.toolEvents} />

                  {msg.structuredData ? <GenieCommerceCards data={msg.structuredData} /> : null}

                  {msg.pendingAction ? <PendingActionNotice action={msg.pendingAction} /> : null}

                  {msg.errorMessage ? (
                    <p
                      role="alert"
                      className="mt-2 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs text-danger"
                    >
                      {msg.errorMessage}
                    </p>
                  ) : null}

                  {msg.untrustedDataNotice ? (
                    <p className="mt-2 flex items-start gap-1.5 text-[10px] text-ink-subtle">
                      <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{msg.untrustedDataNotice}</span>
                    </p>
                  ) : null}
                </div>

                {msg.role === 'USER' ? (
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary-soft text-primary">
                    <User className="h-4 w-4" aria-hidden="true" />
                  </div>
                ) : null}
              </div>
            ))
          )}
          <div ref={endOfMessagesRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(draftMessage);
          }}
          className="border-t border-border bg-surface p-3 sm:p-4"
        >
          {voice.listening ? (
            <div
              role="status"
              aria-live="polite"
              className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary-light px-3 py-2 text-xs text-primary"
            >
              <span className="inline-flex items-center gap-2 font-medium">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent" />
                </span>
                Listening ({voice.activeLocale})…
                {voice.interimTranscript ? (
                  <span className="font-normal text-ink">“{voice.interimTranscript}”</span>
                ) : (
                  <span className="font-normal text-ink-muted">Speak your food request</span>
                )}
              </span>
              <button
                type="button"
                onClick={voice.stop}
                className="cursor-pointer font-semibold underline"
              >
                Stop mic
              </button>
            </div>
          ) : null}

          {voice.error ? (
            <div
              role="alert"
              className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              <span>{voice.error}</span>
              <button
                type="button"
                onClick={voice.clearError}
                className="cursor-pointer font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {tts.statusMessage ? (
            <p className="mb-2 rounded-lg bg-bg px-3 py-1.5 text-[11px] text-ink-muted">
              {tts.statusMessage}
            </p>
          ) : null}

          <div className="flex items-end gap-2">
            <button
              type="button"
              disabled={isStreaming}
              aria-label={voice.listening ? 'Stop voice input' : 'Start voice input'}
              aria-pressed={voice.listening}
              title={
                voice.supported
                  ? `Voice input (${voice.activeLocale})`
                  : 'Voice input not supported in this browser'
              }
              onClick={handleMicToggle}
              className={cn(
                'inline-flex h-[46px] w-[46px] shrink-0 cursor-pointer items-center justify-center rounded-2xl border transition-colors disabled:opacity-50',
                voice.listening
                  ? 'border-accent bg-accent text-white'
                  : voice.supported
                    ? 'border-border-strong bg-bg text-primary hover:border-primary hover:bg-primary-light'
                    : 'border-border bg-bg text-ink-subtle',
              )}
            >
              {voice.listening ? (
                <MicOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Mic className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <textarea
              rows={2}
              maxLength={2000}
              disabled={isStreaming}
              aria-label="Message AI Genie"
              value={draftMessage}
              onChange={(e) => {
                setDraftMessage(e.target.value);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Ask AI Genie or tap the mic to speak… Review text before sending."
              className="max-h-36 min-h-[46px] flex-1 resize-y rounded-2xl border border-border-strong bg-bg px-4 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-primary focus:outline-none disabled:opacity-60"
            />
            {isStreaming ? (
              <Button
                type="button"
                variant="danger"
                size="lg"
                onClick={handleStopStream}
                aria-label="Stop response"
                leftIcon={<Square className="h-4 w-4" aria-hidden="true" />}
              >
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                size="lg"
                disabled={!draftMessage.trim()}
                aria-label="Send message"
                rightIcon={<Send className="h-4 w-4" aria-hidden="true" />}
              >
                Send
              </Button>
            )}
          </div>
          <p className="mt-2 text-[10px] text-ink-subtle">
            Voice only converts speech to editable text and never bypasses checkout confirmation. AI
            Genie never places orders automatically or reveals credentials.
          </p>
        </form>
      </section>

      <Drawer
        open={sidebarDrawerOpen}
        onClose={() => {
          setSidebarDrawerOpen(false);
        }}
        title="Conversations"
        side="left"
      >
        {conversationListContent}
      </Drawer>
    </div>
  );
}
