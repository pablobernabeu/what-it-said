/**
 * A strip of time with one bar for each wording on record. The gaps between
 * bars are the days for which the record cannot say what stood on the page.
 * The table of wordings gives the same dates in words.
 */

import { addDays, day, daysBetween } from './dates.ts';
import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import type { Wording } from './record.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A shorter record has no shape to show. */
const LEAST_DAYS = 21;
const MOST_TICKS = 7;
/** Ticks fall on January and divide the year evenly. */
const STEPS = [1, 2, 3, 4, 6, 12];

export function coverageStrip(wordings: Wording[], lastCheck: string): Html {
  const start = day(wordings[0]!.seen);
  const end = day(lastCheck);
  const span = daysBetween(start, end);
  if (span < LEAST_DAYS) return nothing;
  const at = (moment: string): number => (Math.max(0, Math.min(span, daysBetween(start, moment))) / span) * 100;
  const percent = (value: number): string => `${value.toFixed(2)}%`;

  const bars = wordings.map(({ seen, lastConfirmed }, index) => {
    const [from, until] = [at(seen), at(lastConfirmed)];
    // A wording seen once is a moment and still has to be visible.
    const width = Math.max(until - from, 0.6);
    return html`<rect class="${index % 2 === 0 ? 'one' : 'other'}" x="${percent(Math.min(from, 100 - width))}" y="8" width="${percent(width)}" height="14"/>`;
  });

  const months: { month: number; year: string; x: number }[] = [];
  for (let first = `${start.slice(0, 7)}-01`; first <= end; first = `${addDays(first, 31).slice(0, 7)}-01`) {
    if (first < start) continue;
    months.push({ month: Number(first.slice(5, 7)) - 1, year: first.slice(0, 4), x: at(first) });
  }
  const step = STEPS.find((every) => months.length / every <= MOST_TICKS) ?? 12;
  const ticks = months.filter(({ month, x }) => month % step === 0 && x < 94);
  // A phone has room for every second label only.
  const spare = (month: number): boolean => step < 12 && month % (step === 4 ? 12 : 2 * step) !== 0;

  return html`<svg class="strip" width="100%" height="46" aria-hidden="true" focusable="false">
<line class="gap" x1="0" x2="100%" y1="15" y2="15"/>
${bars}
${ticks.map(
    ({ month, year, x }, index) =>
      html`<line class="tick" x1="${percent(x)}" x2="${percent(x)}" y1="24" y2="29"/><text${spare(month) ? html` class="spare"` : nothing} x="${percent(x)}" y="42">${MONTHS[month]!}${month === 0 || index === 0 ? ` ${year}` : ''}</text>`,
  )}
</svg>
<p class="strip-key">Each bar is a wording on record. Where the line is dotted, the record has no copy.</p>`;
}
