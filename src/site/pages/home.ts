import { clock, longDate } from '../dates.ts';
import { html, nothing } from '../html.ts';
import type { Html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, Link, PageMeta } from '../layout.ts';
import { latest, minorSwitch, renderLedger } from '../ledger.ts';
import { dateExplanation } from '../major-update.ts';
import { ARCHIVED_FEED, topicAddress } from '../paths.ts';
import type { ChangeEntry, HeldRun, SiteRecord } from '../record.ts';
import { capital, count, countInWords } from '../words.ts';
import { listLink, searchField } from './search.ts';

const DAILY = 30;
const ARCHIVED = 12;

/** How to read an entry, for those who see the ledger for the first time. */
export const legend = (to: Link): Html => html`<dl class="legend">
<div><dt><del>Struck</del> and <ins>underlined</ins></dt><dd>Words that GOV.UK removed, and words that it added. Each entry quotes the passages with the most at stake.</dd></div>
<div><dt>Major and minor updates</dt><dd>${dateExplanation(to)}</dd></div>
</dl>`;

/** The two kinds of changes are kept apart, because only the daily ones are news. */
export function ledgers(to: Link, { daily, archived, more, topicFeed }: { daily: ChangeEntry[]; archived: ChangeEntry[]; more: Html; topicFeed?: string }): Html {
  const isTopic = topicFeed !== undefined;
  const ledger = (entries: ChangeEntry[]): Html => html`${
    entries.every((entry) => !entry.shown) ? html`<p class="quiet">${entries.length === 0 ? 'Nothing so far.' : 'Only minor edits so far.'}</p>` : nothing}${entries.length > 0 ? renderLedger(entries, { to, level: 3, withTopic: !isTopic }) : nothing}`;
  return html`<section class="found-daily" aria-labelledby="daily">
<header class="section-head"><h2 id="daily"><span class="sign point" aria-hidden="true"></span>Found by the daily checks</h2>
<a class="feed" href="${to(topicFeed ?? 'feed.xml')}">Feed</a></header>
<p class="section-note">Every page is read once a day. The words changed at some time between two checks.</p>
${ledger(daily)}
</section>
${archived.length === 0
    ? nothing
    : html`<section class="found-archived" aria-labelledby="archived">
<header class="section-head"><h2 id="archived"><span class="sign interval" aria-hidden="true"></span>Found by comparing archived copies</h2>
${isTopic ? nothing : html`<a class="feed" href="${to(ARCHIVED_FEED)}">Feed</a>`}</header>
<p class="section-note">Common Crawl copied these pages now and then. The words changed at some time between a copy and the next reading of the page, which is another copy or the first daily check and can be months later.</p>
${ledger(archived)}
${more}
</section>`}`;
}

/** Changes that nobody has released yet are announced and not shown. */
export const heldNotice = (held: HeldRun[]): Html =>
  html`${held.map(({ day, pages }) => html`<p class="notice">The check of ${longDate(day)} found changes on ${countInWords(pages, 'page')} at once. They are held back until a person has looked at them.</p>\n`)}`;

export function homePage(frame: Frame, record: SiteRecord): string {
  const meta: PageMeta = {
    address: '',
    title: 'a dated record of the wording of GOV.UK guidance',
    description: 'An unofficial, independent record of wording changes on the main guidance pages of GOV.UK, with the text before and after, the dates, and GOV.UK’s own date of the last major update and change notes.',
    section: 'latest',
    feed: { address: 'feed.xml', title: 'What It Said: changes found by the daily checks' },
    quotes: true,
  };
  const to = linker(meta);
  const { lastCheck, pages, topics, held } = record;
  const [daily, archived] = [latest(record.daily, DAILY), latest(record.archived, ARCHIVED)];
  const main = html`<section class="opening">
<h1>What did the guidance say on the day?</h1>
<div class="opening-text">
<p class="lede">What It Said is an unofficial and independent record of the wording of ${pages.length} guidance pages on GOV.UK. It notes what was removed, what was added and when, beside GOV.UK’s own date of the last major update and the notes of its change history.</p>
<p class="last-check">Last check: ${longDate(lastCheck.finished)} at ${clock(lastCheck.finished)}, with ${lastCheck.checked} of ${count(lastCheck.checked + lastCheck.failed.length, 'page')} read.</p>
${heldNotice(held)}</div>
<div class="opening-search">
${searchField(to)}
${listLink(to)}
</div>
</section>
<div class="reading">
${legend(to)}
${minorSwitch([...daily, ...archived])}
</div>
${ledgers(to, {
    daily,
    archived,
    more: html`<p class="more">${capital(count(record.archived.filter((entry) => entry.shown).length, 'change'))} of this kind are on record. Find them on the pages of <a href="#topics">the topics</a>.</p>`,
  })}
<section class="index" aria-labelledby="topics">
<h2 id="topics">Topics</h2>
<ul class="leaders">
${topics.map((topic) => {
    const own = pages.filter((page) => page.topic.id === topic.id).length;
    return html`<li><a href="${to(topicAddress(topic.id))}">${topic.name}</a><span class="dots" aria-hidden="true"></span><span class="number">${count(own, 'page')}</span></li>\n`;
  })}</ul>
<p class="more">The daily changes are also listed <a href="${to('week/')}">week by week</a>.</p>
</section>`;
  return renderPage(frame, meta, main);
}
