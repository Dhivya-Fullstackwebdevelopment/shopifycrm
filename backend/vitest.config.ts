import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { setupFiles: ['tests/setup.ts'], testTimeout: 20000, fileParallelism: false, include: ['tests/**/*.test.ts'] } });
