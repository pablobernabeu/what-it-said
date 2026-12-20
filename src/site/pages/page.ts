/** The page of one GOV.UK page: its changes, its wordings and a way to find the wording of a day. */

import { atOn, clock, day, longDate } from '../dates.ts';
import { heading, html, join, nothing } from '../html.ts';
import type { Html } from '../html.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, Link, PageMeta } from '../layout.ts';
import { renderLeads } from '../lead.ts';
import { evidence, returnLine, when } from '../ledger.ts';
import { dateExplanation, dateLine, majorUpdateNow, newestNote } from '../major-update.ts';
import { belongTogether, renderPassage } from '../passage.ts';
import { archiveAddress, changeAnchor, liveAddress, topicAddress } from '../paths.ts';
import { isMinor } from '../rank.ts';
import { isArchived, wordingsOf } from '../record.ts';
import type { ChangeEntry, PageEntry, VersionEntry } from '../record.ts';
import { coverageStrip } from '../strip.ts';
import { eventLine, isCounted } from '../summary.ts';
import type { StoredChange } from '../../store.ts';
import type { BlockChange } from '../../types.ts';
import { capital, countInWords, LABEL_NAMES, SOURCE_NAMES } from '../words.ts';

/** With more passages than these, the ones with the most at stake are quoted first. */
const EASY_TO_READ = 10;

function pieces(blocks: BlockChange[], entry: ChangeEntry): BlockChange[][] {
  const groups: BlockChange[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    if (last && belongTogether(last[0]!, block, entry)) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

/** 'Amount, condition, link'. Rewording is named only where there is nothing else to say. */
const labelLine = (blocks: BlockChange[]): string => {
  const labels = [...new Set(blocks.flatMap((block) => block.labels))];
  const telling = labels.filter((label) => label !== 'wording' || labels.length === 1);
  const moved = blocks[0]!.op === 'moved' ? ['moved'] : [];
  return capital([...moved, ...telling.map((label) => LABEL_NAMES[label].toLowerCase())].join(', '));
};

/** Passages under the same heading share one line of context. */
function passages(blocks: BlockChange[], entry: ChangeEntry): Html {
  let context = '';
  return html`${pieces(blocks, entry).map((group) => {
    const own = group[0]!.context;
    const fresh = own.join('\n') !== context && own.length > 0;
    context = own.join('\n');
    return html`<div class="passage">
<p class="label">${labelLine(group)}</p>
<div class="words">${fresh ? html`<p class="context">${join(own.map((title) => html`<span>${title}</span>`), html`<span aria-hidden="true"> / </span>`)}</p>` : nothing}
${renderPassage(group, entry)}</div>
</div>
`;
  })}`;
}

/** Two wordings of one day need their times to be told apart. */
function wordingLinks(from: VersionEntry, until: VersionEntry, { after, before }: StoredChange, to: Link): Html {
  const sameDay = day(after) === day(before);
  const link = (entry: VersionEntry, moment: string): Html =>
    html`<a href="${to(entry.address)}">What it said on ${longDate(moment)}${sameDay ? ` at ${clock(moment)}` : ''}</a>`;
  return html`<p class="then"><span>${link(from, after)}</span> <span>${link(until, before)}</span></p>`;
}

/** GOV.UK's data tell when a page was last sent out, which can place a change more closely than two copies do. */
function sentOut({ change, to }: ChangeEntry): Html {
  const sent = to?.version.sentOutAt;
  if (!sent || sent <= change.after || sent >= change.before) return nothing;
  return html`<p class="note">GOV.UK last sent the page out ${atOn(sent)}, so the new wording was there by then.</p>`;
}

/** 'Twelve passages changed, and two only moved.' */
function tally({ change }: ChangeEntry): string {
  const counted = change.blocks.filter(isCounted).length;
  const moved = change.blocks.length - counted;
  const changed = counted > 0 ? `${capital(countInWords(counted, 'passage'))} changed` : '';
  if (moved === 0) return changed;
  return counted > 0 ? `${changed}, and ${countInWords(moved, 'other')} only moved` : `${capital(countInWords(moved, 'passage'))} moved`;
}

function renderChange(entry: ChangeEntry, to: Link): Html {
  const { change, interval, from } = entry;
  const weighty = change.blocks.filter((block) => !isMinor(block));
  const minor = change.blocks.filter(isMinor);
  const isLong = weighty.length > EASY_TO_READ;
  return html`<article class="change ${interval ? 'interval' : 'point'}" id="${changeAnchor(change.id)}">
<header>${heading(3, when(entry))}<p class="source">${evidence([entry])}</p></header>
<div class="account">
${returnLine(entry, to)}<p class="summary">${change.kind === 'wording' ? `${tally(entry)}${isLong ? '. Those with the most at stake:' : '.'}` : eventLine(change)}</p>
${isLong ? renderLeads(entry, { ...entry.account, others: 0 }) : nothing}${dateLine(entry)}
${sentOut(entry)}
${change.kind !== 'wording' && change.changeNote ? html`<p class="note">GOV.UK’s own note: <q>${change.changeNote}</q></p>` : nothing}
${from && entry.to ? wordingLinks(from, entry.to, change, to) : nothing}
</div>
${passages(weighty.length > 0 ? weighty : minor, entry)}
${weighty.length > 0 && minor.length > 0
    ? html`<details class="rest"><summary>${capital(countInWords(minor.length, 'edit'))} that the rules judged minor</summary>
${passages(minor, entry)}</details>`
    : nothing}
</article>
`;
}

/** How a version differs from the one before. */
function difference({ changes }: PageEntry, { address, repeats, doubt }: VersionEntry, index: number): Html | string {
  if (index === 0) return 'The first on record';
  if (doubt) return doubt === 'held' ? 'Waiting to be checked' : 'A fault or a new template, and no edit';
  if (repeats) return 'None. The same text from another source';
  const change = changes.find((entry) => entry.to?.address === address)?.change;
  if (!change) return 'The same text, in another order or other paragraphs';
  const counted = change.blocks.filter(isCounted).length;
  return html`<a href="#${changeAnchor(change.id)}">${counted > 0 ? `${countInWords(counted, 'passage')} changed` : 'passages moved'}</a>`;
}

function wordingsTable(page: PageEntry, to: Link): Html {
  const rows = page.versions.map((entry, index) => {
    const { version, address } = entry;
    const next = page.versions[index + 1]?.version;
    return html`<tr data-seen="${version.seen}" data-confirmed="${version.lastConfirmed}" data-text="${version.hash.slice(0, 12)}" data-daily="${isArchived(version) ? 'no' : 'yes'}" data-address="${to(address)}">
<th scope="row"><a href="${to(address)}">${longDate(version.seen)}${next === undefined ? ' (the latest)' : ''}</a></th>
<td>${longDate(version.lastConfirmed)}</td>
<td>${SOURCE_NAMES[version.source]}</td>
<td>${difference(page, entry, index)}</td>
</tr>
`;
  });
  return html`<div class="scroll"><table class="wordings"${page.missed.length > 0 ? html` data-missed="${page.missed.join(' ')}"` : nothing}>
<thead><tr><th scope="col">First seen</th><th scope="col">Last confirmed</th><th scope="col">Source</th><th scope="col">Difference</th></tr></thead>
<tbody>
${rows.reverse()}</tbody>
</table></div>`;
}

function status(page: PageEntry, frame: Frame): Html {
  const { state } = page;
  if (state.status === 'withdrawn') return html`<p class="notice">GOV.UK has withdrawn this page. The text is still online there.</p>`;
  if (state.status === 'redirected') return html`<p class="notice">The address now leads to ${state.redirectedTo ?? 'another page'}. The wordings below are from before.</p>`;
  if (state.status === 'removed') return html`<p class="notice">The page is no longer on GOV.UK. The wordings below are from before.</p>`;
  if (state.failing) return html`<p class="notice">The page could not be read since ${longDate(state.failing.since)}. The last check that succeeded was on ${longDate(state.lastConfirmed)}.</p>`;
  return day(state.lastConfirmed) === day(frame.lastCheck) ? nothing : html`<p class="notice">Last read on ${longDate(state.lastConfirmed)}.</p>`;
}

export function pagePage(frame: Frame, page: PageEntry): string {
  const { state, title, topic, versions, changes } = page;
  const meta: PageMeta = {
    address: page.address,
    title,
    description: `Recorded wordings and changes of gov.uk${state.path}, from ${longDate(state.firstSeen)} on. Unofficial and independent.`,
    section: 'pages',
    feed: { address: `${page.address}feed.xml`, title: `What It Said: ${title}` },
    quotes: true,
  };
  const to = linker(meta);
  const wordings = wordingsOf(page);
  const main = html`<header class="page-head">
<p class="crumb"><a href="${to(topicAddress(topic.id))}">${topic.name}</a></p>
<h1>${title}</h1>
<dl class="facts">
<div><dt>On GOV.UK</dt><dd><a href="${liveAddress(state.path)}">gov.uk${state.path}</a></dd></div>
<div><dt>Last major update, in GOV.UK’s data</dt><dd>${majorUpdateNow(page)}</dd></div>
${newestNote(page)}<div><dt>On record since</dt><dd>${longDate(state.firstSeen)}</dd></div>
<div><dt>Official archive</dt><dd><a href="${archiveAddress(state.path)}">UK Government Web Archive</a></dd></div>
</dl>
${status(page, frame)}
</header>
<section class="finding" aria-labelledby="find">
<h2 id="find">The wording on a day</h2>
<form class="finder" hidden>
<label for="day">Choose a day</label>
<div class="field"><input type="date" id="day" min="2010-01-01" max="${day(frame.lastCheck)}" required><button type="submit">Find the wording</button></div>
<div class="answer" role="status" data-archive="${archiveAddress(state.path)}" data-live="${liveAddress(state.path)}"></div>
</form>
${coverageStrip(wordings, frame.lastCheck)}
<p>${wordings.length === 1
    ? html`One wording is on record: <a href="${to(versions[0]!.address)}">the full text as first seen on ${longDate(versions[0]!.version.seen)}</a>.`
    : html`${capital(countInWords(wordings.length, 'wording'))} are on record, <a href="#wordings">listed with their dates</a>.`}</p>
</section>
<section aria-labelledby="changes">
<h2 id="changes">What changed</h2>
${changes.length > 0
    ? html`<p class="section-note">${dateExplanation(to)}</p>
<div class="ledger full">
${changes.map((entry) => renderChange(entry, to))}</div>`
    : html`<p class="quiet">No change of wording has been recorded since ${longDate(state.firstSeen)}.</p>`}
</section>
<section aria-labelledby="wordings">
<h2 id="wordings">Wordings on record</h2>
${wordingsTable(page, to)}
<p class="more">New changes to this page appear in <a href="${to(`${page.address}feed.xml`)}">its feed</a>. <a href="${to('methods/')}">How the record is made</a>.</p>
</section>`;
  return renderPage(frame, meta, main);
}
