import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Database test files share one local database and reuse the same test phone numbers;
    // running them one after another keeps their transactions from waiting on each other.
    fileParallelism: false,
  },
});
