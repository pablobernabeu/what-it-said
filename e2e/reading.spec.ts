/** The main paths of a reader, on the real record. The copy of /pip that Common Crawl took on 9 March 2026 is a fixed part of it. */

import { expect, test } from '@playwright/test';

const DAY = 86_400_000;

test('the home page says that it is unofficial and leads to a change', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What did the guidance say on the day?');
  await expect(page.locator('main')).toContainText('unofficial and independent record');
  await expect(page.locator('.last-check')).toContainText(/Last check: \d+ \w+ \d{4} at \d\d:\d\d, with \d+ of \d+ pages read/);
  const entry = page.locator('.entry:not(.minor)').first();
  const title = await entry.getByRole('heading').innerText();
  await entry.getByRole('link').first().click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.locator('article.change:target')).toBeInViewport();
});

test('minor edits appear when the switch is on', async ({ page }) => {
  await page.goto('./');
  const minor = page.locator('.entry.minor').first();
  test.skip((await page.locator('.entry.minor').count()) === 0, 'The newest entries hold no minor edit today.');
  await expect(minor).toBeHidden();
  await page.getByLabel(/Show minor edits too/).first().check();
  await expect(minor).toBeVisible();
});

test('search finds a page by title, by address and by topic', async ({ page }) => {
  await page.goto('./');
  const field = page.getByRole('searchbox', { name: 'Find a page' });
  await field.fill('personal indep');
  // Pages that have the words in a heading follow the one that has them in its title.
  await expect(page.locator('.results a').first()).toHaveText('Personal Independence Payment (PIP)');
  await expect(page.locator('.found')).toHaveText(/^\d+ results?$/);
  await field.fill('zzzz');
  await expect(page.locator('.found')).toHaveText(/No page on record fits/);
  await field.fill('https://www.gov.uk/pip/eligibility');
  await expect(page.locator('.results a')).toHaveCount(1);
  await field.press('Enter');
  await expect(page).toHaveURL(/\/page\/pip\/$/);
});

test('search knows the short names that advisers use', async ({ page }) => {
  await page.goto('./');
  const field = page.getByRole('searchbox', { name: 'Find a page' });
  for (const [query, title] of [['UC', /Universal Credit/], ['section 21', /evict/i], ['ILR', /settle|indefinite leave/i]] as const) {
    await field.fill(query);
    await expect(page.locator('.results').getByRole('link', { name: title }).first()).toBeVisible();
  }
});

test('the theme follows the system until somebody chooses, and the choice lasts', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('./');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  const background = (): Promise<string> => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  expect(await background()).not.toBe(light);
  await page.goto('about/');
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'Light theme' })).toBeVisible();
});

test('a page shows what was removed and added, with its source and dates', async ({ page }) => {
  await page.goto('page/pip/');
  // More copies may narrow the dates of this change down, but the rates of April 2026 stay part of it.
  const change = page.locator('article.change').filter({ has: page.locator('del', { hasText: '£73.90' }) }).filter({ has: page.locator('ins', { hasText: '£76.70' }) }).first();
  await expect(change).toContainText(/Between \d+ \w+( \d{4})? and \d+ \w+ 2026/);
  await expect(change).toContainText(/Copies from Common Crawl/);
  await expect(change).toContainText(/In GOV\.UK’s data, the date of the last major update was .* before and after\. The page shows no date\./);
  const row = change.getByRole('row', { name: /Daily living part/ });
  await expect(row.locator('del').first()).toHaveText('£73.90');
  await expect(row.locator('ins').first()).toHaveText('£76.70');
  await expect(row.locator('del').first()).toHaveCSS('text-decoration-line', 'line-through');
  await change.getByRole('link', { name: /^What it said on/ }).first().click();
  await expect(page.locator('main')).toContainText('£73.90');
});

test('the finder leads to the wording of a day', async ({ page }) => {
  await page.goto('page/pip/');
  await page.getByLabel('Choose a day').fill('2026-03-09');
  await page.getByRole('button', { name: 'Find the wording' }).click();
  await page.locator('.answer').getByRole('link', { name: /on 9 March 2026 it said this$/ }).first().click();
  await expect(page).toHaveURL(/\/page\/pip\/on\/2026-03-09\/$/);
  await expect(page.locator('.as-of')).toHaveText('as copied by Common Crawl on 9 March 2026');
});

test('the finder does not guess about a day in a gap or before the record', async ({ page }) => {
  await page.goto('page/pip/');
  const rows = await page.locator('.wordings tbody tr').evaluateAll((all) => all.map((row) => ({ seen: row.getAttribute('data-seen')!, confirmed: row.getAttribute('data-confirmed')! })).reverse());
  const before = rows.findIndex((row, index) => rows[index + 1] && Date.parse(rows[index + 1]!.seen) - Date.parse(row.confirmed) > 2 * DAY);
  // A whole day after the one of the last reading lies inside the gap.
  const inGap = new Date(Date.parse(rows[before]!.confirmed) + DAY).toISOString().slice(0, 10);
  const answer = page.locator('.answer');
  await page.getByLabel('Choose a day').fill(inGap);
  await page.getByRole('button', { name: 'Find the wording' }).click();
  await expect(answer).toContainText('falls in a gap');
  await expect(answer).toContainText('cannot say which wording stood there');
  await expect(answer.getByRole('link')).toHaveCount(3);

  await page.getByLabel('Choose a day').fill('2015-01-01');
  await page.getByRole('button', { name: 'Find the wording' }).click();
  await expect(answer).toContainText(/The record of this page begins at \d\d:\d\d on/);
  await expect(answer.getByRole('link', { name: 'The UK Government Web Archive' })).toBeVisible();
});

test('a recorded wording can be cited with its address and the day of reading', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.setFixedTime('2027-01-05T10:00:00Z');
  await page.goto('page/pip/on/2026-03-09/');
  await expect(page.locator('.provenance')).toContainText('This is an old wording');
  await page.getByRole('button', { name: 'Copy the citation' }).click();
  const citation = await page.evaluate(() => navigator.clipboard.readText());
  expect(citation).toContain('GOV.UK, ‘Personal Independence Payment (PIP)’, https://www.gov.uk/pip, wording in a copy taken by Common Crawl on 9 March 2026 at');
  expect(citation).toContain('/page/pip/on/2026-03-09/ (opened on 5 January 2027)');
});

test('a notice appears by itself when the last check is more than three days old', async ({ page }) => {
  await page.goto('./');
  const checked = Date.parse((await page.locator('.stale').getAttribute('data-checked'))!);
  await page.clock.setFixedTime(checked + 2 * DAY);
  await page.reload();
  await expect(page.locator('.stale')).toBeHidden();
  await page.clock.setFixedTime(checked + 4 * DAY);
  await page.reload();
  await expect(page.locator('.stale')).toBeVisible();
  await expect(page.locator('.stale')).toContainText('4 days ago');
});

test('an address that does not exist gets a page with a search', async ({ page }) => {
  const response = await page.goto('page/no-such-page/');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('There is nothing at this address');
  await page.getByRole('searchbox').fill('carer');
  await page.locator('.results a').first().click();
  await expect(page).toHaveURL(/\/page\/carers-allowance\/$/);
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });

  test('everything but search and finder can be read', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('.entry:not(.minor)').first()).toBeVisible();
    await expect(page.getByRole('searchbox')).toBeHidden();
    await page.getByRole('link', { name: 'All pages by topic' }).click();
    await page.getByRole('link', { name: 'Personal Independence Payment (PIP)' }).click();
    await expect(page.getByLabel('Choose a day')).toBeHidden();
    await page.locator('.wordings').getByRole('link', { name: '9 March 2026', exact: true }).click();
    await expect(page.locator('.copy')).toContainText('£73.90');
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const address of ['./', 'page/pip/', 'page/pip/on/2026-03-09/', 'topic/visas/', 'methods/', 'data/', 'pages/']) {
    test(`nothing on ${address} is wider than the screen`, async ({ page }) => {
      await page.goto(address);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    });
  }
});

test('a recorded wording prints without the parts that only serve the screen', async ({ page }) => {
  await page.goto('page/pip/on/2026-03-09/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.masthead nav')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Copy the citation' })).toBeHidden();
  await expect(page.locator('.provenance')).toBeVisible();
  await expect(page.locator('.copy')).toBeVisible();
});

test('on paper, folded edits are open and the dates stand clear of the words', async ({ page }) => {
  await page.goto('page/legal-aid/');
  const folded = page.locator('details.rest').first();
  await expect(folded).not.toHaveAttribute('open');
  await page.emulateMedia({ media: 'print' });
  await page.evaluate(() => dispatchEvent(new Event('beforeprint')));
  await expect(folded).toHaveAttribute('open');
  await page.setViewportSize({ width: 700, height: 1000 });
  const overlapping = await page.locator('article.change').evaluateAll((all) =>
    all.filter((article) => {
      const [date, account] = [article.querySelector('header')!, article.querySelector('.account')!].map((part) => part.getBoundingClientRect());
      return date!.right > account!.left && date!.bottom > account!.top;
    }).length);
  expect(overlapping).toBe(0);
  await page.evaluate(() => dispatchEvent(new Event('afterprint')));
  await expect(folded).not.toHaveAttribute('open');
});
