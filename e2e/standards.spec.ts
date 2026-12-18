/** Accessibility in both themes, the security policy, and feeds as a browser reads them. */

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES: Record<string, string> = {
  home: './',
  'all pages': 'pages/',
  topic: 'topic/visas/',
  'page with changes': 'page/pip/',
  'recorded wording': 'page/pip/on/2026-03-09/',
  'weekly summaries': 'week/',
  week: 'week/2026-12-14/',
  methods: 'methods/',
  data: 'data/',
  about: 'about/',
  'missing page': 'page/no-such-page/',
};

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`in the ${colorScheme} theme`, () => {
    test.use({ colorScheme });
    for (const [name, address] of Object.entries(PAGES)) {
      test(`axe finds no fault with the ${name}`, async ({ page }) => {
        await page.goto(address);
        // Faults hide in what is closed, so everything is opened first.
        for (const box of await page.locator('input[type=checkbox]').all()) await box.check();
        await page.evaluate(() => document.querySelectorAll('details').forEach((details) => (details.open = true)));
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        expect(violations.map(({ id, nodes }) => `${id}: ${nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
      });
    }
  });
}

test('axe finds no fault with the answers of search and finder', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('searchbox').fill('visa');
  await expect(page.locator('.results a').first()).toBeVisible();
  expect((await new AxeBuilder({ page }).include('.search').analyze()).violations).toEqual([]);
  await page.goto('page/pip/');
  await page.getByLabel('Choose a day').fill('2015-01-01');
  await page.keyboard.press('Enter');
  await expect(page.locator('.answer')).not.toBeEmpty();
  expect((await new AxeBuilder({ page }).include('.finder').analyze()).violations).toEqual([]);
});

test('the keyboard reaches the content first by the skip link, with a visible focus', async ({ page }) => {
  await page.goto('./');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to the content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
});

test('no page breaks the security policy, sets a cookie or asks another site for anything', async ({ page, context, baseURL }) => {
  const elsewhere: string[] = [];
  const messages: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL!)) elsewhere.push(request.url());
  });
  page.on('console', (message) => {
    // The browser itself notes the status of the missing page.
    if (['error', 'warning'].includes(message.type()) && !message.text().includes('404')) messages.push(message.text());
  });
  page.on('pageerror', (error) => messages.push(String(error)));
  for (const address of Object.values(PAGES)) {
    await page.goto(address, { waitUntil: 'networkidle' });
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  }
  expect(elsewhere).toEqual([]);
  expect(messages).toEqual([]);
  expect(await context.cookies()).toEqual([]);
});

test('only a chosen theme is kept on the device', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /theme$/ }).click();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['what-it-said-theme']);
});

test('browsers read the feeds as XML', async ({ page }) => {
  await page.goto('./');
  // The feeds of topics hold daily changes, so a quiet topic may have an empty one.
  for (const [address, least] of [['feed.xml', 1], ['archived/feed.xml', 1], ['topic/visas/feed.xml', 0], ['page/pip/feed.xml', 1]] as const) {
    const feed = await page.evaluate(async (from) => {
      const parsed = new DOMParser().parseFromString(await (await fetch(from)).text(), 'application/xml');
      return { name: parsed.documentElement.localName, error: parsed.querySelector('parsererror')?.textContent ?? '', entries: parsed.querySelectorAll('entry').length };
    }, address);
    expect(feed.error, address).toBe('');
    expect(feed.name, address).toBe('feed');
    expect(feed.entries, address).toBeGreaterThanOrEqual(least);
  }
});
