import { defineConfig } from '@playwright/test';

const PORT = 4180;
const address = `http://127.0.0.1:${PORT}/what-it-said/`;

/** The tests read the site in `dist/`, so `npm run build` comes first. */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  // One browser at a time is enough for a static site, and kind to small machines.
  workers: 1,
  timeout: 60_000,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: address,
    locale: 'en-GB',
    timezoneId: 'Europe/London',
    // Build servers have the browser that Playwright installs. Elsewhere the installed Chrome is used.
    ...(process.env['CI'] ? {} : { channel: 'chrome' }),
  },
  webServer: {
    command: `node src/serve.ts --port ${PORT}`,
    url: address,
    reuseExistingServer: !process.env['CI'],
  },
});
