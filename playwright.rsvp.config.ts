import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3001';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/rsvp.setup.ts',
  timeout: 60_000,
  testMatch: ['**/rsvp.local.ts', '**/organizer.local.ts', '**/admin.local.ts'],
  expect: { timeout: 15_000 },
  use: { baseURL, browserName: 'chromium', actionTimeout: 15_000 },
  webServer: {
    command: 'npm run rsvp:serve',
    env: { PARTYPASS_TEST_CHECKOUT: '1' },
    url: baseURL,
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
