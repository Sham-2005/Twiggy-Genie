import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';
import { createApiRateLimiter } from '../../apps/api/src/middleware/rate-limit.js';

let activeServer: Server | undefined;

afterEach(async () => {
  if (activeServer) {
    const s = activeServer;
    activeServer = undefined;
    await new Promise<void>((resolve, reject) => {
      s.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
});

describe('Phase 2 baseline security hardening', () => {
  it('disables X-Powered-By, applies Helmet headers, and hides stack traces on malformed JSON', async () => {
    const env = loadEnv({
      NODE_ENV: 'production',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'error',
      JWT_ACCESS_SECRET: crypto.randomBytes(32).toString('hex'),
      JWT_REFRESH_SECRET: crypto.randomBytes(32).toString('hex'),
    });
    const app = createApp(env);
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    activeServer = server;
    const { port } = server.address() as AddressInfo;

    const health = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    expect(health.headers.get('x-powered-by')).toBeNull();
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');

    const badJson = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"broken": ',
    });
    expect(badJson.status).toBe(400);
    const bodyText = await badJson.text();
    expect(bodyText).toContain('INVALID_JSON');
    expect(bodyText).not.toContain('SyntaxError');
  });

  it('enforces rate limiting and returns 429 TOO_MANY_REQUESTS envelope', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'error',
    });
    const app = createApp(env, {
      apiRateLimiter: createApiRateLimiter(2, 60_000),
    });
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => {
        resolve(s);
      });
    });
    activeServer = server;
    const { port } = server.address() as AddressInfo;

    expect((await fetch(`http://127.0.0.1:${port}/api/v1/health`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${port}/api/v1/health`)).status).toBe(200);
    const blocked = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toContain('TOO_MANY_REQUESTS');
  });
});
