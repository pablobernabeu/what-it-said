/**
 * Draws the picture that previews of shared links show, from the site itself,
 * so that it follows the typefaces, the colours and the wording. Run it after a
 * change to the opening of the home page or to the look of an entry:
 *
 *   npm run build && node e2e/make-image.ts
 */

import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { DIST_DIR } from '../src/build.ts';
import { startServer } from '../src/serve.ts';
import { PROJECT_DIR } from '../src/store.ts';

/** The name, the question and one entry, in the proportions of a link preview. */
const CARD = `
  nav, .theme-switch, .skip, .opening-text, .opening-search, .reading, .index, .section-head, .section-note, .more, .others, .standing-date, .topic, footer { display: none !important; }
  .masthead, main { max-width: none; padding-inline: 72px; }
  .masthead { padding-top: 54px; }
  .wordmark { font-size: 44px; }
  .standing { font-size: 22px; }
  main { padding-block: 0; }
  .opening { margin-top: 56px !important; }
  .opening h1 { font-size: 62px; white-space: nowrap; }
  main > section { margin-top: 0; }
  .ledger { margin-top: 68px; }
  .day { --margin: 300px; --gutter: 56px; }
  .day > header h3 { font-size: 26px; }
  .source { font-size: 19px; }
  .entry h4 { font-size: 36px; }
  .leads { max-width: none; }
  .place { font-size: 21px; }
  .said { font-size: 29px; }
`;

const { server, url } = await startServer(0, DIST_DIR);
const browser = await chromium.launch(process.env['CI'] ? {} : { channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, bypassCSP: true, colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(url);
  await page.addStyleTag({ content: CARD });
  const drawn = await page.evaluate(async () => {
    const isAmount = (edit: Element): boolean => /^£[\d,.]+$/.test(edit.textContent!);
    const isSwap = (said: Element): boolean => ['del', 'ins'].every((mark) => said.querySelectorAll(mark).length === 1) && [...said.querySelectorAll('del, ins')].every(isAmount);
    // The home page may have no such entry today, and some topic always has one.
    for (const address of ['./', ...[...document.querySelectorAll<HTMLAnchorElement>('.leaders a')].map((link) => link.href)]) {
      const source = new DOMParser().parseFromString(await (await fetch(address)).text(), 'text/html');
      const item = [...source.querySelectorAll('.leads li')].find((one) => isSwap(one.querySelector('.said')!));
      const day = item?.closest('.day');
      if (!item || !day) continue;
      for (const other of day.querySelectorAll('.entry, .leads li')) if (!other.contains(item)) other.remove();
      const ledger = document.querySelector('.ledger')!;
      for (const section of document.querySelectorAll('main > section:not(.opening)')) if (!section.contains(ledger)) section.remove();
      ledger.replaceChildren(document.adoptNode(day));
      return true;
    }
    return false;
  });
  if (!drawn) throw new Error('No entry on record has one amount in the place of another.');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(PROJECT_DIR, 'site', 'social.png') });
} finally {
  await browser.close();
  server.close();
}
