import { day, longDate } from '../dates.ts';
import { html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { latest, minorSwitch } from '../ledger.ts';
import { majorUpdateNow } from '../major-update.ts';
import { topicAddress } from '../paths.ts';
import { wordingsOf } from '../record.ts';
import type { ChangeEntry, SiteRecord } from '../record.ts';
import type { Topic } from '../../types.ts';
import { count } from '../words.ts';
import { ledgers, legend } from './home.ts';

const LATEST = 30;

export function topicPage(frame: Frame, record: SiteRecord, topic: Topic): string {
  const address = topicAddress(topic.id);
  const pages = record.pages.filter((page) => page.topic.id === topic.id);
  const own = (entries: ChangeEntry[]): ChangeEntry[] => entries.filter((entry) => entry.page.topic.id === topic.id);
  const [daily, archived] = [latest(own(record.daily), LATEST), latest(own(record.archived), LATEST)];
  const meta: PageMeta = {
    address,
    title: topic.name,
    description: `Recorded wording changes on ${pages.length} GOV.UK pages about ${topic.name.toLowerCase()}, with the text before and after.`,
    section: 'pages',
    feed: { address: `${address}feed.xml`, title: `What It Said: ${topic.name}` },
    quotes: true,
  };
  const to = linker(meta);
  const isCut = daily.length + archived.length < own(record.daily).length + own(record.archived).length;
  const main = html`<header class="page-head">
<p class="crumb"><a href="${to('pages/')}">All pages</a></p>
<h1>${topic.name}</h1>
<p class="lede">${topic.summary} ${count(pages.length, 'page')} on record, <a href="#pages">listed below</a>.</p>
</header>
<div class="reading">
${legend(to)}
${minorSwitch([...daily, ...archived])}
</div>
${ledgers(to, { daily, archived, topicFeed: `${address}feed.xml`, more: html`${isCut ? html`<p class="more">Older changes are on the pages listed below.</p>` : ''}` })}
<section aria-labelledby="pages">
<h2 id="pages">Pages on record</h2>
<div class="scroll"><table class="register">
<thead><tr><th scope="col">Page</th><th scope="col">Last change found</th><th scope="col" class="number">Wordings</th><th scope="col">Last major update, in GOV.UK’s data</th></tr></thead>
<tbody>
${pages.map((page) => {
    const last = page.changes[0]?.change.before;
    return html`<tr><th scope="row"><a href="${to(page.address)}">${page.title}</a></th><td>${last ? html`<time datetime="${day(last)}">${longDate(last)}</time>` : 'None yet'}</td><td class="number">${wordingsOf(page).length}</td><td>${majorUpdateNow(page)}</td></tr>\n`;
  })}</tbody>
</table></div>
</section>`;
  return renderPage(frame, meta, main);
}
