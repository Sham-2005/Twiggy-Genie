import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@twiggy/shared': path.resolve(rootDir, 'packages/shared/src/index.ts'),
      '@twiggy/ai-engine': path.resolve(rootDir, 'packages/ai-engine/src/index.ts'),
      '@twiggy/mcp-server': path.resolve(rootDir, 'packages/mcp-server/src/index.ts'),
      '@twiggy/recommendation-engine': path.resolve(
        rootDir,
        'packages/recommendation-engine/src/index.ts',
      ),
      '@twiggy/database': path.resolve(rootDir, 'database/src/index.ts'),
    },
  },
  test: {
    globals: false,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
    fileParallelism: false,
  },
});
