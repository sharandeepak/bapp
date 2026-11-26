import { defineConfig, devices } from '@playwright/test';

// Parallel worktrees each set their own E2E_PORT, so one never reuses another's dev server.
const PORT = Number(process.env.E2E_PORT ?? 8099);

// E2E runs the Expo web build in a phone-sized browser. Each test gets a fresh browser
// context, so each test starts with an empty database.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'android-phone',
      // Local runs use the installed Google Chrome. CI installs Chromium with `npx playwright install chromium`.
      use: { ...devices['Pixel 7'], channel: process.env.CI ? undefined : 'chrome' },
    },
  ],
  webServer: {
    command: `npx expo start --web --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { CI: '1', EXPO_NO_TELEMETRY: '1' },
  },
});
