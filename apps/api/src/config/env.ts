import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root .env when present (never overrides already-set process env vars).
for (const candidate of [
  path.resolve(__dirname, '../../../../.env'),
  path.resolve(__dirname, '../../../../../.env'),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

const optionalSecretSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim().length === 0 ? undefined : value),
  z.string().min(32, 'must be at least 32 characters long').optional(),
);

const optionalUrlSchema = z.preprocess(
  (value) => (typeof value === 'string' && value.trim().length === 0 ? undefined : value),
  z.string().min(1).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:5173'),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: optionalUrlSchema,
  DIRECT_URL: optionalUrlSchema,
  JWT_ACCESS_SECRET: optionalSecretSchema,
  JWT_REFRESH_SECRET: optionalSecretSchema,
  JWT_ISSUER: z.string().min(1).default('twiggy-genie-x'),
  JWT_AUDIENCE: z.string().min(1).default('twiggy-genie-x-api'),
  JWT_ACCESS_EXPIRES_IN: z.string().min(1).default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
  TAX_RATE_BPS: z.coerce.number().int().min(0).max(5000).default(500),
  DELIVERY_FEE_BASE_PAISE: z.coerce.number().int().min(0).max(100_000).default(3000),
  DELIVERY_FEE_PER_KM_PAISE: z.coerce.number().int().min(0).max(10_000).default(500),
  FREE_DELIVERY_THRESHOLD_PAISE: z.coerce.number().int().min(0).max(1_000_000).default(49_900),
  PLATFORM_FEE_PAISE: z.coerce.number().int().min(0).max(100_000).default(0),
  AI_PROVIDER: z.preprocess(
    (v) =>
      typeof v === 'string' && v.trim().length === 0
        ? undefined
        : v?.toString().trim().toLowerCase(),
    z.enum(['gemini', 'groq', 'none']).default('none'),
  ),
  AI_MODEL: z.preprocess(
    (v) => (typeof v === 'string' && v.trim().length === 0 ? undefined : v),
    z.string().min(1).default('gemini-2.0-flash'),
  ),
  GEMINI_API_KEY: optionalUrlSchema,
  AI_API_KEY: optionalUrlSchema,
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(12_000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  AI_INPUT_COST_PER_1M_USD: z.coerce.number().min(0).optional(),
  AI_OUTPUT_COST_PER_1M_USD: z.coerce.number().min(0).optional(),
  RECOMMENDATION_CACHE_TTL_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
  WEATHER_PROVIDER: z.preprocess(
    (v) =>
      typeof v === 'string' && v.trim().length === 0
        ? undefined
        : v?.toString().trim().toLowerCase(),
    z.enum(['open_meteo', 'none']).default('open_meteo'),
  ),
  WEATHER_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(7200).default(1800),
  SLOW_REQUEST_THRESHOLD_MS: z.coerce.number().int().min(100).max(30_000).default(1500),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(10_000),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export function assertAuthEnvConfigured(env: AppEnv): {
  accessSecret: string;
  refreshSecret: string;
} {
  if (!env.JWT_ACCESS_SECRET || !env.JWT_REFRESH_SECRET) {
    throw new Error(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET (min 32 chars each) must be configured in environment variables.',
    );
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct values.');
  }
  return {
    accessSecret: env.JWT_ACCESS_SECRET,
    refreshSecret: env.JWT_REFRESH_SECRET,
  };
}
