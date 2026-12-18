import { html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { topicAddress } from '../paths.ts';
import type { SiteRecord } from '../record.ts';
import { searchField } from './search.ts';

export function allPagesPage(frame: Frame, { topics, pages }: SiteRecord): string {
  const meta: PageMeta = {
    address: 'pages/',
    title: 'Pages on record',
    description: `The ${pages.length} GOV.UK pages whose wording is recorded, by topic.`,
    section: 'pages',
    quotes: true,
  };
  const to = linker(meta);
  const main = html`<header class="page-head">
<h1>Pages on record</h1>
<p class="lede">The record covers ${pages.length} pages in ${topics.length} topics. They were chosen because people act on them and because a change of words there can cost money, time or a right.</p>
${searchField(to)}
</header>
${topics.map(
    (topic) => html`<section class="shelf" aria-labelledby="${topic.id}">
<h2 id="${topic.id}"><a href="${to(topicAddress(topic.id))}">${topic.name}</a></h2>
<ul>
${pages.filter((page) => page.topic.id === topic.id).map(({ title, address }) => html`<li><a href="${to(address)}">${title}</a></li>\n`)}</ul>
</section>
`,
  )}`;
  return renderPage(frame, meta, main);
}
