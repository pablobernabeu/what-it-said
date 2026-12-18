import { html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, PageMeta } from '../layout.ts';
import { listLink, searchField } from './search.ts';

export function notFoundPage(frame: Frame): string {
  const meta: PageMeta = {
    address: '404.html',
    title: 'No such page',
    description: 'There is nothing at this address.',
    quotes: false,
    hideFromSearch: true,
    anyDepth: true,
  };
  const to = linker(meta);
  const main = html`<header class="page-head">
<h1>There is nothing at this address</h1>
<p class="lede">The address may be mistyped, or the GOV.UK page may not be one of those on record. To find a wording, look up the page and choose a day there.</p>
${searchField(to)}
${listLink(to)}
</header>`;
  return renderPage(frame, meta, main);
}
