import { defineConfig, devices } from '@playwright/test';

// End-to-end tests in a real browser against the local API, web app and database.
// Needs: pnpm db:up, pnpm db:migrate, pnpm db:dev-users. The global setup seeds sample data.
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }], // phone-first (Architecture.md §3)
  webServer: [
    {
      command: 'node --env-file=.env apps/api/src/index.ts',
      url: 'http://localhost:3000/api/v1/health',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter @obh/web dev',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
