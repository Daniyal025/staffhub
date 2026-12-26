import { defineConfig, devices } from '@playwright/test';

/**
 * Tests against the production image behind the edge Worker. The stack is already running: see the
 * Stack job in .github/workflows/ci.yml.
 */
export default defineConfig({
  testDir: './e2e-stack',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:8787',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
