import { html } from '../html.ts';
import type { Html } from '../html.ts';
import type { Link } from '../layout.ts';
import type { PageEntry, SiteRecord } from '../record.ts';
import type { SearchIndex } from '../find-page.ts';
import { pageAddress, topicAddress } from '../paths.ts';
import { SEARCH_TERMS } from '../search-terms.ts';

/** Without scripts the field stays hidden, and the list of all pages takes its place. */
export function searchField(to: Link): Html {
  return html`<form class="search" role="search" data-index="${to('assets/search.json')}" data-root="${to('')}" hidden>
<label for="search">Find a page</label>
<p class="hint" id="search-hint">A title, a subject such as ‘section 21’ or a GOV.UK address</p>
<input type="search" id="search" autocomplete="off" spellcheck="false" aria-describedby="search-hint">
<p class="found" role="status"></p>
<ul class="results"></ul>
</form>`;
}

/** 'Overview', 'Eligibility' and 'How to apply' stand on so many pages that they lead to none. */
const COMMON = 8;

const headingsOf = ({ versions }: PageEntry): string[] =>
  versions.at(-1)!.version.blocks.filter(({ kind }) => kind === 'part' || kind === 'heading').map(({ text }) => text);

/** For every page but the list itself. */
export const listLink = (to: Link): Html => html`<p class="all-pages"><a href="${to('pages/')}">All pages by topic</a></p>`;

/** Compact, because the browser loads it as soon as somebody starts to type. */
export function searchIndex({ topics, pages }: SiteRecord): string {
  const places = new Map(topics.map((topic, index) => [topic.id, index]));
  const positions = new Map(pages.map(({ state }, index) => [state.path, index]));
  const spread = new Map<string, number>();
  const own = pages.map((page) => new Set(headingsOf(page)));
  for (const headings of own) for (const heading of headings) spread.set(heading, (spread.get(heading) ?? 0) + 1);
  const index: SearchIndex = {
    topics: topics.map((topic) => [topic.name, topicAddress(topic.id)]),
    pages: pages.map(({ state, title, topic }, at) => [
      title, pageAddress(state.path), places.get(topic.id)!, [...own[at]!].filter((heading) => heading !== state.title && spread.get(heading)! < COMMON),
    ]),
    terms: SEARCH_TERMS.map(([terms, paths]): SearchIndex['terms'][number] => [terms, paths.flatMap((path) => positions.get(path) ?? [])]).filter(([, found]) => found.length > 0),
  };
  return JSON.stringify(index);
}
