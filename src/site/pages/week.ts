/** Weekly summaries, from the first daily check on. */

import { datePair, longDate } from '../dates.ts';
import { html, nothing } from '../html.ts';
import type { Html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { minorSwitch, renderLedger } from '../ledger.ts';
import { dateExplanation } from '../major-update.ts';
import { weekAddress } from '../paths.ts';
import type { SiteRecord, Week } from '../record.ts';
import { capital, countInWords, list } from '../words.ts';
import { heldNotice } from './home.ts';

const spanOf = (week: Week): string => datePair(week.monday, week.sunday).replace(' and ', ' to ');

/** What happened in a week, in two or three sentences. */
function account({ changes, days }: Week): Html {
  const pages = new Set(changes.map((entry) => entry.page.address)).size;
  const important = changes.filter((entry) => entry.shown);
  const recorded = important.filter((entry) => entry.change.publicDateMoved === 'yes').length;
  const missed = days.filter((one) => one.run === undefined).map((one) => longDate(one.day));
  const weighty = important.length === 1 ? 'One change was more than a minor edit' : `${capital(countInWords(important.length, 'change'))} were more than minor edits`;
  const major =
    recorded === 0
      ? important.length === 1 ? 'GOV.UK did not record it as a major update.' : 'GOV.UK recorded none of them as a major update.'
      : recorded === important.length
        ? `GOV.UK recorded ${important.length === 1 ? 'it' : 'all of them'} as ${important.length === 1 ? 'a major update' : 'major updates'}.`
        : `GOV.UK recorded ${countInWords(recorded, 'of them', 'of them')} as ${recorded === 1 ? 'a major update' : 'major updates'}.`;
  const found =
    changes.length === 0
      ? 'No change of wording was found.'
      : important.length === 0
        ? `${capital(countInWords(pages, 'page'))} changed, with minor edits only.`
        : `${capital(countInWords(pages, 'page'))} changed. ${weighty}, by the rules of this record. ${major}`;
  return html`${found} ${missed.length === 0 ? nothing : `There was no check on ${list(missed)}, so a change may be dated a day late.`}`;
}

export function weekPage(frame: Frame, record: SiteRecord, index: number): string {
  const week = record.weeks[index]!;
  const meta: PageMeta = {
    address: weekAddress(week.monday),
    title: `Week of ${longDate(week.monday)}`,
    description: `Wording changes found on GOV.UK guidance pages from ${spanOf(week)}.`,
    section: 'weeks',
    quotes: true,
  };
  const to = linker(meta);
  const [later, earlier] = [record.weeks[index - 1], record.weeks[index + 1]];
  const running = week.days.length < 7;
  const main = html`<header class="page-head">
<p class="crumb"><a href="${to('week/')}">Weekly summaries</a></p>
<h1>${spanOf(week)}</h1>
<p class="lede">${account(week)}${running ? ` ${index === 0 ? 'The week is not over.' : 'The daily record began in this week.'}` : ''}</p>
${heldNotice(record.held.filter(({ day }) => day >= week.monday && day <= week.sunday))}</header>
${week.changes.length === 0
    ? nothing
    : html`<section aria-labelledby="changes"><header class="section-head"><h2 id="changes">Changes</h2>
${minorSwitch(week.changes)}</header>
<p class="section-note">${dateExplanation(to)}</p>
${renderLedger(week.changes, { to, level: 3 })}</section>`}
<nav class="neighbours" aria-label="Other weeks"><ul>
${earlier ? html`<li><a href="${to(weekAddress(earlier.monday))}" rel="prev">The week before</a></li>` : nothing}
${later ? html`<li><a href="${to(weekAddress(later.monday))}" rel="next">The week after</a></li>` : nothing}
</ul></nav>`;
  return renderPage(frame, meta, main);
}

export function weeksPage(frame: Frame, record: SiteRecord): string {
  const meta: PageMeta = {
    address: 'week/',
    title: 'Weekly summaries',
    description: 'Wording changes on GOV.UK guidance pages, week by week.',
    section: 'weeks',
    quotes: false,
  };
  const to = linker(meta);
  const main = html`<header class="page-head">
<h1>Weekly summaries</h1>
<p class="lede">One page for each week of daily checks. Changes found in copies from Common Crawl belong to no week, and stand on the pages of their topics.</p>
</header>
<ol class="weeks" reversed>
${record.weeks.map((week) => html`<li><h2><a href="${to(weekAddress(week.monday))}">${spanOf(week)}</a></h2><p>${account(week)}</p></li>\n`)}</ol>`;
  return renderPage(frame, meta, main);
}
