import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import type { ApiResponse, HealthCheckResponse } from '@twiggy/shared';
import { createApp } from '../../apps/api/src/app.js';
import { loadEnv } from '../../apps/api/src/config/env.js';

describe('API health endpoint', () => {
  it('returns 200 OK with typed health payload', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      API_HOST: '127.0.0.1',
      API_PORT: '4000',
      CORS_ORIGIN: 'http://localhost:5173',
      LOG_LEVEL: 'error',
    });

    const app = createApp(env);
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => {
        resolve(listening);
      });
    });

    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
      expect(response.status).toBe(200);

      const body = (await response.json()) as ApiResponse<HealthCheckResponse>;
      expect(body.success).toBe(true);
      expect(body.data?.status).toBe('ok');
      expect(body.data?.service).toBe('Twiggy Genie X');
      expect(body.data?.environment).toBe('test');
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((closeErr) => {
          if (closeErr) reject(closeErr);
          else resolve();
        });
      });
    }
  });
});
