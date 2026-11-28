import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
    globalSetup: ['tests/globalSetup.ts'],
    env: {
      DATABASE_URL: 'postgresql://eurowindow:eurowindow@localhost:5433/eurowindow?schema=test',
      STORAGE_DIR: './storage-test',
      JWT_SECRET: 'test-secret-test-secret-test-secret',
    },
  },
});
