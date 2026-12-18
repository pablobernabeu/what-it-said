/** One recorded wording in full, with its provenance and a sentence to cite it by. */

import { atOn, clock, day, daysBetween, longDate } from '../dates.ts';
import { dateShown } from '../../document-types.ts';
import type { StoredVersion } from '../../store.ts';
import { html, nothing } from '../html.ts';
import type { Html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, Link, PageMeta } from '../layout.ts';
import { absolute, archiveAddress, changeAnchor, crawlAddress, liveAddress } from '../paths.ts';
import { fullTitle, isArchived, wordingsOf } from '../record.ts';
import type { PageEntry, VersionEntry, Wording } from '../record.ts';
import { partsOf, renderWording } from '../wording.ts';
import { SOURCE_NAMES } from '../words.ts';

const PARTS_WORTH_LISTING = 3;

/** 'as copied by Common Crawl on 10 April 2026'. The record is younger than its archived copies and must not claim them. */
const asFound = ({ source }: StoredVersion): string => (source === 'govuk-content-api' ? 'as read from GOV.UK on' : `as copied by ${SOURCE_NAMES[source]} on`);

/** For how long the wording is known to have stood, and on what evidence. */
function provenance({ version }: VersionEntry, { lastConfirmed }: Wording, next: Wording | undefined): Html {
  const { seen, source, sentOutAt } = version;
  const origin = isArchived(version)
    ? html`The text comes from a copy taken by ${SOURCE_NAMES[source]} on ${longDate(seen)} at ${clock(seen)}.`
    : html`The text was read from GOV.UK on ${longDate(seen)} at ${clock(seen)}.`;
  const sent = sentOutAt && sentOutAt < seen ? ` GOV.UK had last sent the page out ${atOn(sentOutAt)}.` : '';
  const last =
    seen === lastConfirmed
      ? next === undefined
        ? nothing
        : html` It was not seen again unchanged.`
      : html` The same wording was last seen ${atOn(lastConfirmed)}.`;
  const after = next === undefined ? nothing : html` Another wording was found ${atOn(next.seen)}.`;
  const gap =
    next === undefined ? nothing : daysBetween(lastConfirmed, next.seen) > 1 ? html` The record cannot say on which day between the two dates the words changed.` : nothing;
  return html`${origin}${sent}${last}${after}${gap}`;
}

const DOUBTS = {
  held: 'The check that found this wording found changes on many pages at once. Nobody has looked at them yet, so this text may be faulty.',
  discarded: 'This text differs from the one before because of a fault or a new template, and not because GOV.UK edited the page.',
} as const;

const majorUpdate = ({ publicUpdatedAt, documentType }: StoredVersion): string =>
  publicUpdatedAt
    ? `GOV.UK’s data gave ${longDate(publicUpdatedAt)} as the last major update${dateShown(documentType) === 'not-shown' ? ', which the page did not show' : ''}.`
    : 'GOV.UK’s data gave no date for a major update.';

/** Lets anybody fetch the very bytes that the text was taken from. */
function copies({ version: { warc = [] } }: VersionEntry): Html {
  if (warc.length === 0) return nothing;
  return html`<details class="copies"><summary>How to fetch the archived copy</summary>
${warc.map(
    ({ time, path, crawl, file, offset, length }) => html`<p>gov.uk${path} as read on ${longDate(time)} at ${clock(time)}, from the crawl ${crawl}:
<code>curl -r ${offset}-${offset + length - 1} ${crawlAddress(file)} | gunzip</code></p>\n`,
  )}</details>`;
}

/** Names whoever made the copy, because the project did not yet exist when most archived copies were taken. */
function citation(page: PageEntry, { version, address }: VersionEntry, { lastConfirmed }: Wording): string {
  const { seen, source } = version;
  const unchanged = day(seen) === day(lastConfirmed) ? '' : ` and last seen unchanged on ${longDate(lastConfirmed)}`;
  const moment = `${longDate(seen)} at ${clock(seen)} UK time${unchanged}`;
  const origin = isArchived(version) ? `wording in a copy taken by ${SOURCE_NAMES[source]} on ${moment}` : `wording read from GOV.UK on ${moment}`;
  return `GOV.UK, ‘${fullTitle({ ...page.state, title: version.title })}’, ${liveAddress(page.state.path)}, ${origin}. Kept by What It Said, ${absolute(address)}`;
}

function neighbours(page: PageEntry, index: number, to: Link): Html {
  const [earlier, later] = [page.versions[index - 1], page.versions[index + 1]];
  if (!earlier && !later) return nothing;
  return html`<nav class="neighbours" aria-label="Other wordings of this page"><ul>
${earlier ? html`<li><a href="${to(earlier.address)}" rel="prev">${page.versions[index]!.repeats ? 'The same wording' : 'The wording before'}, from ${longDate(earlier.version.seen)}</a></li>` : nothing}
${later ? html`<li><a href="${to(later.address)}" rel="next">${later.repeats ? 'The same wording' : 'The wording after'}, from ${longDate(later.version.seen)}</a></li>` : nothing}
</ul></nav>`;
}

export function versionPage(frame: Frame, page: PageEntry, index: number): string {
  const entry = page.versions[index]!;
  const { version, address } = entry;
  const wordings = wordingsOf(page);
  const own = wordings.findIndex((wording) => wording.versions.includes(entry));
  const next = wordings[own + 1];
  const seen = longDate(version.seen);
  const title = fullTitle({ ...page.state, title: version.title });
  const found = asFound(version);
  const meta: PageMeta = {
    address,
    title: `${title}, ${found} ${seen}`,
    description: `The full text of gov.uk${page.state.path} ${found} ${seen}. An unofficial copy for reference.`,
    section: 'pages',
    quotes: true,
    hideFromSearch: true,
  };
  const to = linker(meta);
  const change = page.changes.find((candidate) => candidate.to === entry);
  const parts = partsOf(version.blocks);
  const main = html`<header class="page-head copy-head">
<p class="crumb"><a href="${to(page.address)}">All changes and wordings of this page</a></p>
<h1>${title}</h1>
<p class="as-of">${found} <time datetime="${version.seen}">${seen}</time></p>
<div class="provenance">
<p>${next ? 'This is an old wording. Do not rely on it for what applies now.' : 'This is the latest wording on record, and the live page may have changed since the last check.'} Read <a href="${liveAddress(page.state.path)}">the live page</a> or <a href="${archiveAddress(page.state.path)}">the official archive</a>.</p>
<p>${provenance(entry, wordings[own]!, next)} ${majorUpdate(version)}${change ? html` <a href="${to(page.address)}#${changeAnchor(change.change.id)}">What had changed</a>.` : nothing}</p>
${entry.doubt ? html`<p>${DOUBTS[entry.doubt]}</p>\n` : nothing}</div>
${copies(entry)}
<div class="cite"><h2 id="cite">To cite this wording</h2>
<p class="citation" id="citation">${citation(page, entry, wordings[own]!)}<span class="opened"></span></p>
<button type="button" class="copier" data-copies="citation" hidden>Copy the citation</button>
<p class="hint copy-hint">Add the day on which you opened this address.</p></div>
${parts.length >= PARTS_WORTH_LISTING ? html`<nav class="parts" aria-label="Parts of the text"><ol>${parts.map(({ id, title }) => html`<li><a href="#${id}">${title}</a></li>`)}</ol></nav>` : nothing}
</header>
<div class="copy-grid">
<p class="watch" aria-hidden="true">${seen}<span>${found.replace(/ on$/, '')}</span></p>
<article class="copy">
${renderWording(version.blocks, version.title)}</article>
</div>
<p class="end">End of the text ${found} ${seen}.</p>
${neighbours(page, index, to)}`;
  return renderPage(frame, meta, main);
}
