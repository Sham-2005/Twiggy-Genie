import { err, ok, type Result } from '@twiggy/shared';
import type {
  AiGenerationRequest,
  AiGenerationResponse,
  AiPricingRate,
  AiProvider,
  AiProviderError,
  AiUsageMetrics,
} from '../interfaces.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_RETRIES = 2;

export interface GeminiProviderOptions {
  apiKey: string;
  model: string;
  timeoutMs?: number;
  maxRetries?: number;
  pricing?: AiPricingRate;
  fetchFn?: typeof fetch;
}

interface GeminiApiBody {
  candidates?: {
    content?: {
      parts?: { text?: string }[];
    };
    finishReason?: string;
  }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function estimateCostUsd(
  promptTokens: number,
  completionTokens: number,
  pricing?: AiPricingRate,
): number | null {
  if (!pricing) return null;
  const inputCost = (promptTokens / 1_000_000) * pricing.inputPerMillionUsd;
  const outputCost = (completionTokens / 1_000_000) * pricing.outputPerMillionUsd;
  return Math.round((inputCost + outputCost) * 1_000_000) / 1_000_000;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Google Gemini REST API provider.
 * Sends API key strictly via the `x-goog-api-key` header (never in URL query string or logs).
 */
export class GeminiAiProvider implements AiProvider {
  readonly name = 'gemini' as const;
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly pricing: AiPricingRate | undefined;
  private readonly fetchFn: typeof fetch;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.pricing = options.pricing;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async generate(
    request: AiGenerationRequest,
  ): Promise<Result<AiGenerationResponse, AiProviderError>> {
    const url = `${GEMINI_API_BASE}/${encodeURIComponent(this.model)}:generateContent`;
    const body = {
      ...(request.systemInstruction
        ? { systemInstruction: { parts: [{ text: request.systemInstruction }] } }
        : {}),
      contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
      generationConfig: {
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: request.maxOutputTokens ?? 512,
      },
    };

    let lastError: AiProviderError = {
      code: 'PROVIDER_UNAVAILABLE',
      message: 'AI provider could not be reached.',
      retryable: true,
    };

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, this.timeoutMs);

      try {
        const res = await this.fetchFn(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (res.status === 401 || res.status === 403) {
          return err({
            code: 'INVALID_API_KEY',
            message: 'AI provider rejected credentials.',
            retryable: false,
          });
        }

        if (res.status === 429) {
          lastError = {
            code: 'RATE_LIMITED',
            message: 'AI provider rate limit exceeded.',
            retryable: true,
          };
          if (attempt < this.maxRetries) {
            await sleep(250 * 2 ** attempt);
            continue;
          }
          return err(lastError);
        }

        if (res.status >= 500) {
          lastError = {
            code: 'PROVIDER_UNAVAILABLE',
            message: `AI provider returned HTTP ${res.status}.`,
            retryable: true,
          };
          if (attempt < this.maxRetries) {
            await sleep(250 * 2 ** attempt);
            continue;
          }
          return err(lastError);
        }

        if (!res.ok) {
          return err({
            code: 'BAD_RESPONSE',
            message: `AI provider rejected request with HTTP ${res.status}.`,
            retryable: false,
          });
        }

        const data = (await res.json()) as GeminiApiBody;
        const text =
          data.candidates?.[0]?.content?.parts
            ?.map((part) => part.text ?? '')
            .join('')
            .trim() ?? '';

        if (!text) {
          return err({
            code: 'BAD_RESPONSE',
            message: 'AI provider returned an empty response.',
            retryable: false,
          });
        }

        const promptTokens = data.usageMetadata?.promptTokenCount ?? 0;
        const completionTokens = data.usageMetadata?.candidatesTokenCount ?? 0;
        const totalTokens = data.usageMetadata?.totalTokenCount ?? promptTokens + completionTokens;
        const usage: AiUsageMetrics = {
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostUsd: estimateCostUsd(promptTokens, completionTokens, this.pricing),
        };

        return ok({
          content: text,
          model: this.model,
          provider: 'gemini',
          finishReason: data.candidates?.[0]?.finishReason ?? 'STOP',
          usage,
        });
      } catch (error) {
        clearTimeout(timer);
        const isAbort = error instanceof Error && error.name === 'AbortError';
        lastError = isAbort
          ? {
              code: 'TIMEOUT',
              message: `AI provider timed out after ${this.timeoutMs}ms.`,
              retryable: true,
            }
          : {
              code: 'PROVIDER_UNAVAILABLE',
              message: 'AI provider network error.',
              retryable: true,
            };
        if (attempt < this.maxRetries) {
          await sleep(200 * 2 ** attempt);
          continue;
        }
      }
    }

    return err(lastError);
  }
}
