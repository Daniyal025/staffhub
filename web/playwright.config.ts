import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the real API and the web dev server. Each test opens its own demo
 * workspace through "Try a demo", so no seeded passwords are needed.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'npm run dev -w api',
      cwd: '..',
      url: 'http://localhost:4000/health',
      // Local reruns open many demos; the default of 3 an hour per address would stop them.
      env: { SANDBOX_IP_LIMIT_PER_HOUR: '1000' },
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npm run dev -w web',
      cwd: '..',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
