/**
 * The downloads. The text of every version is not repeated here: it is on the
 * page of that version and, as JSON, in the repository.
 */

import { dateShown } from '../document-types.ts';
import { safeName, versionFileName } from '../store.ts';
import { shownOn } from './major-update.ts';
import { absolute, changeAnchor, crawlAddress, REPOSITORY } from './paths.ts';
import type { ChangeEntry, SiteRecord } from './record.ts';
import { plainSummary } from './summary.ts';
import { ATTRIBUTION, OWN_LAYER } from './words.ts';

type Cell = string | number | boolean | null | undefined;

const cell = (value: Cell): string => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

const toCsv = (columns: string[], rows: Cell[][]): string =>
  [columns, ...rows].map((row) => `${row.map(cell).join(',')}\r\n`).join('');

/** Columns of each table, with the meaning that the data page prints. */
export const CHANGE_COLUMNS = {
  change_id: 'Path of the page and the moment at which the new wording was first seen. The same in every row of one change.',
  page_path: 'Path of the page on GOV.UK.',
  page_title: 'Title of the page at that moment.',
  topic: 'Topic of the record, such as ‘benefits’.',
  kind: '‘wording’ for a change of text, or ‘withdrawn’, ‘redirected’, ‘removed’ or ‘restored’ for an event of the whole page.',
  source: 'Where the earlier text comes from: ‘govuk-content-api’ for daily checks, ‘common-crawl’ for copies from Common Crawl.',
  last_seen_before: 'The last moment at which the earlier wording was seen (UTC).',
  first_seen_after: 'The first moment at which the new wording was seen (UTC). The change fell between the two.',
  public_date_moved: '‘yes’ if GOV.UK’s date of the last major update or the newest note of its change history for the page moved with the words, ‘no’ if neither did, ‘unknown’ if there was nothing to compare. On guides the date does not always move when a note is added, so ‘no’ does not show that the edit was published as minor.',
  public_date_before: 'The last major update in GOV.UK’s data beside the earlier wording (UTC).',
  public_date_after: 'The last major update in GOV.UK’s data beside the new wording (UTC).',
  date_shown_to_readers: 'Whether pages of this type show that date to readers: ‘yes’, ‘no’, or ‘another’ for pages that show a date of another kind.',
  change_note: 'For a change of wording, the newest note of GOV.UK’s change history, where that note moved with the words and is dated after the earlier wording. For a withdrawn page, GOV.UK’s explanation.',
  notes_between: 'Every note of GOV.UK’s change history that the record holds and that is dated between the two readings, one to a line, each as its date (UTC), ‘ | ’ and its words. Over a long interval a note may belong to an edit other than this one.',
  important: '‘true’ if the change is more than a minor edit, as the methods page explains.',
  returned: 'Where the change brought back an earlier wording, the moment at which that wording was first seen (UTC).',
  passage: 'Number of the passage within the change, from 1.',
  operation: '‘changed’, ‘added’, ‘removed’ or ‘moved’.',
  under: 'The part and the heading under which the passage stands, with ‘ / ’ between them.',
  under_before: 'For a passage that moved, or that was edited and now stands under another heading or introducing sentence, the part and the heading above its old place.',
  introduced_by: 'For a list item, the sentence that introduces it, such as ‘You can claim if:’.',
  introduced_by_before: 'For a list item that moved, or that was edited and now stands in another list, the sentence that introduced it at its old place.',
  block: 'What the passage is: paragraph, list-item, table-row, heading, part or callout.',
  labels: 'Labels of the passage, with a space between them.',
  text_before: 'The earlier text. In table rows ‘ | ’ stands between cells.',
  text_after: 'The new text.',
  summary: 'The leading passages of the change, as the site quotes them, with ‘ / ’ between them. Words in square brackets were removed or added.',
  address: 'Address of the change on this site.',
} as const;

export const VERSION_COLUMNS = {
  page_path: 'Path of the page on GOV.UK.',
  page_title: 'Title of the page in that wording.',
  topic: 'Topic of the record.',
  first_seen: 'When the wording was first seen (UTC).',
  last_confirmed: 'When the wording was last seen unchanged (UTC).',
  source: 'Where the text comes from, as in the table of changes.',
  public_date: 'The last major update in GOV.UK’s data when the wording was first seen (UTC).',
  date_shown_to_readers: 'Whether the page showed that date to readers, as in the table of changes.',
  sent_out: 'When GOV.UK had last sent the page out for any reason, where that is known (UTC). The wording stood there from then at the latest.',
  sha256: 'Checksum of the text and its links.',
  passages: 'Number of headings, paragraphs, list items and table rows.',
  archive_address: 'For copies from Common Crawl, the address of the file that holds the copy among many others.',
  archive_offset: 'For Common Crawl, the byte at which the copy begins in that file.',
  archive_length: 'For Common Crawl, the length of the copy in bytes. It is compressed with gzip.',
  address: 'Address of the full text on this site.',
  json: 'Address of the full text as JSON, in the repository.',
} as const;

const SHOWN = { shown: 'yes', 'not-shown': 'no', 'another-date': 'another' } as const;

function changeRows(entry: ChangeEntry): Cell[][] {
  const { change, page, account, returned, notes } = entry;
  const common = [
    change.id, change.path, change.title, change.topic, change.kind, change.source, change.after, change.before,
    change.publicDateMoved, change.publicDateBefore, change.publicDateAfter, SHOWN[shownOn(entry)], change.changeNote,
    notes.map(({ date, note }) => `${date} | ${note}`).join('\n'), change.important || change.kind !== 'wording', returned?.version.seen,
  ];
  const closing = [plainSummary(change, account), absolute(`${page.address}#${changeAnchor(change.id)}`)];
  if (change.blocks.length === 0) return [[...common, ...Array<Cell>(10).fill(''), ...closing]];
  return change.blocks.map((block, index) => [
    ...common, index + 1, block.op, block.context.join(' / '), block.contextBefore?.join(' / '), block.lead, block.leadBefore, (block.after ?? block.before)!.kind, block.labels.join(' '), block.before?.text, block.after?.text, ...closing,
  ]);
}

export function changesCsv({ changes }: SiteRecord): string {
  return toCsv(Object.keys(CHANGE_COLUMNS), changes.flatMap(changeRows));
}

/** The same changes as JSON, with the links of each passage, which the table leaves out. */
export function changesJson({ changes, lastCheck }: SiteRecord): string {
  const entries = changes.map((entry) => {
    const { change, page, account, returned, notes } = entry;
    const { blocks, id, ...rest } = change;
    return JSON.stringify({
      id,
      ...rest,
      notesBetween: notes,
      dateShownToReaders: SHOWN[shownOn(entry)],
      returned: returned?.version.seen,
      summary: plainSummary(change, account),
      address: absolute(`${page.address}#${changeAnchor(id)}`),
      passages: blocks.map(({ diff: _diff, ...block }) => block),
    });
  });
  return `{"lastCheck":${JSON.stringify(lastCheck.finished)},"licence":${JSON.stringify(`${ATTRIBUTION} ${OWN_LAYER}`)},"changes":[\n${entries.join(',\n')}\n]}\n`;
}

export function versionsCsv({ pages }: SiteRecord): string {
  const rows = pages.flatMap(({ state, topic, versions }) =>
    versions.map(({ version, address }): Cell[] => [
      state.path, version.title, topic.id, version.seen, version.lastConfirmed, version.source, version.publicUpdatedAt, SHOWN[dateShown(version.documentType)], version.sentOutAt, version.hash, version.blocks.length,
      version.warc?.[0] && crawlAddress(version.warc[0].file), version.warc?.[0]?.offset, version.warc?.[0]?.length, absolute(address), `${REPOSITORY}/blob/main/data/pages/${safeName(state.path)}/versions/${versionFileName(version.seen)}`,
    ]),
  );
  return toCsv(Object.keys(VERSION_COLUMNS), rows);
}
