import { err } from '@twiggy/shared';
import type { AiEngineConfig, AiProvider } from '../interfaces.js';
import { GeminiAiProvider } from './gemini-provider.js';

export class NullAiProvider implements AiProvider {
  readonly name = 'none' as const;
  readonly model = 'deterministic-rules';

  generate() {
    return Promise.resolve(
      err({
        code: 'NOT_CONFIGURED' as const,
        message: 'LLM provider is not configured; using deterministic engine.',
        retryable: false,
      }),
    );
  }
}

export function createAiProvider(config: AiEngineConfig): AiProvider {
  if (config.provider === 'gemini') {
    if (!config.apiKey || config.apiKey.trim().length === 0) {
      return new NullAiProvider();
    }
    return new GeminiAiProvider({
      apiKey: config.apiKey.trim(),
      model: config.model || 'gemini-2.0-flash',
      ...(config.timeoutMs !== undefined ? { timeoutMs: config.timeoutMs } : {}),
      ...(config.maxRetries !== undefined ? { maxRetries: config.maxRetries } : {}),
      ...(config.pricing !== undefined ? { pricing: config.pricing } : {}),
    });
  }

  if (config.provider === 'groq') {
    // Provider interface ready for Groq implementation in future phases.
    return {
      name: 'groq',
      model: config.model || 'unconfigured',
      generate: () =>
        Promise.resolve(
          err({
            code: 'UNSUPPORTED_PROVIDER' as const,
            message: 'Groq provider adapter is reserved for a future release.',
            retryable: false,
          }),
        ),
    };
  }

  return new NullAiProvider();
}
