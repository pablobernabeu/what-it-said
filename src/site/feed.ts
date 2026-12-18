/** Atom feeds. Entries quote what changed, so that a reader needs no visit to see it. */

import { months } from './dates.ts';
import { escape, html } from './html.ts';
import type { Html } from './html.ts';
import { renderLeads } from './lead.ts';
import { returnLine, whenPlain } from './ledger.ts';
import { dateLine } from './major-update.ts';
import { renderPassage } from './passage.ts';
import { absolute, changeAnchor } from './paths.ts';
import { isArchived } from './record.ts';
import type { ChangeEntry } from './record.ts';
import { briefTitle } from './summary.ts';
import { ATTRIBUTION, OWN_LAYER } from './words.ts';

const MOST_ENTRIES = 50;
/** With more passages than these, an entry quotes the leading ones. */
const MOST_PASSAGES = 8;

export interface Feed {
  address: string;
  title: string;
  subtitle: string;
  /** The page that shows the same entries. */
  page: string;
  entries: ChangeEntry[];
  /** When the record was last checked, for a feed that has no entries yet. */
  updated: string;
}

function content(entry: ChangeEntry): Html {
  const { change } = entry;
  const link = absolute(`${entry.page.address}#${changeAnchor(change.id)}`);
  const isShort = change.kind === 'wording' && change.blocks.length <= MOST_PASSAGES;
  const passages = change.blocks.map(
    (block) => html`<div>${block.context.length > 0 ? html`<p><em>${block.context.join(' / ')}</em></p>` : ''}${renderPassage([block], entry)}</div>\n`,
  );
  return html`<p>${whenPlain(entry)}</p>
${returnLine(entry, absolute)}${isShort ? passages : renderLeads(entry, entry.account, link)}
${dateLine(entry)}
<p>From What It Said, an unofficial record. ${ATTRIBUTION}</p>`;
}

/** The date of an archived change stands first in its title, since the change may be a year old when it is found. */
const titleOf = ({ change, page, account }: ChangeEntry): string =>
  briefTitle(page.title, change, account, isArchived(change) ? months(change.after, change.before) : '');

/** A change is announced when it is recorded. */
export function renderFeed({ address, title, subtitle, page, entries, updated }: Feed): string {
  const chosen = entries.slice(0, MOST_ENTRIES);
  const newest = chosen.map(({ change }) => change.before).sort().at(-1) ?? updated;
  const items = chosen.map((entry) => {
    const { change } = entry;
    const link = escape(absolute(`${entry.page.address}#${changeAnchor(change.id)}`));
    return `<entry>
<id>${link}</id>
<title>${escape(titleOf(entry))}</title>
<link href="${link}"/>
<updated>${change.before}</updated>
<category term="${escape(entry.page.topic.id)}" label="${escape(entry.page.topic.name)}"/>
<content type="html">${escape(content(entry).markup)}</content>
</entry>
`;
  });
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-GB">
<id>${escape(absolute(address))}</id>
<title>${escape(title)}</title>
<subtitle>${escape(subtitle)}</subtitle>
<link rel="self" type="application/atom+xml" href="${escape(absolute(address))}"/>
<link rel="alternate" type="text/html" href="${escape(absolute(page))}"/>
<updated>${newest}</updated>
<author><name>What It Said</name></author>
<rights>${escape(`${ATTRIBUTION} ${OWN_LAYER}`)}</rights>
${items.join('')}</feed>
`;
}
