/** Turns neighbouring versions of a page into entries of its list of changes. */

import { compareBlocks } from './compare.ts';
import { closingDates } from './store.ts';
import type { PageState, StoredChange, StoredVersion } from './store.ts';
import type { ChangeLabel, PageVersion, PublicDateMoved, TopicId } from './types.ts';

type Dated = Pick<PageVersion, 'publicUpdatedAt' | 'latestChangeNote' | 'source'>;

const DAILY: PageVersion['source'] = 'govuk-content-api';

const MINOR_LABELS: ChangeLabel[] = ['link', 'contact', 'wording'];

export const isImportant = (labels: ChangeLabel[]): boolean => labels.some((label) => !MINOR_LABELS.includes(label));

/**
 * Whether GOV.UK told readers of an update between two versions, by its date
 * or by a new entry in the page's own history.
 *
 * Web pages hide a history that the API holds for some guides. A note that is
 * missing on one side of an archived copy and the API is therefore no evidence.
 */
export function publicDateMoved(before: Dated, after: Dated): PublicDateMoved {
  if (before.publicUpdatedAt && after.publicUpdatedAt && before.publicUpdatedAt !== after.publicUpdatedAt) return 'yes';
  const [old, latest] = [before.latestChangeNote, after.latestChangeNote];
  const comparable = before.source === after.source || (old !== null && latest !== null);
  if (comparable && latest && (latest.date !== old?.date || latest.note !== old.note)) return 'yes';
  return before.publicUpdatedAt && after.publicUpdatedAt ? 'no' : 'unknown';
}

/**
 * Returns null when the text was only split into other paragraphs. `earlier`
 * holds the versions before `before`, in which the new wording may have stood.
 */
export function wordingChange(before: StoredVersion, after: StoredVersion, topic: TopicId, earlier: StoredVersion[] = []): StoredChange | null {
  if (before.hash === after.hash) return null;
  const blocks = compareBlocks(before.blocks, after.blocks);
  if (blocks.length === 0) return null;
  const labels = [...new Set(blocks.flatMap((block) => block.labels))];
  const dates = closingDates(before);
  const moved = publicDateMoved({ ...dates, source: before.source }, after);
  const note = after.latestChangeNote;
  const returned = earlier.findLast((version) => version.hash === after.hash)?.seen;
  return {
    id: `${after.path}@${after.seen}`,
    path: after.path,
    title: after.title,
    topic,
    kind: 'wording',
    // A comparison with an archived copy is never passed off as a daily one.
    source: before.source === DAILY ? after.source : before.source,
    after: before.lastConfirmed,
    before: after.seen,
    publicDateMoved: moved,
    publicDateBefore: dates.publicUpdatedAt,
    publicDateAfter: after.publicUpdatedAt,
    // The note belongs to this change only if it was written since the earlier wording.
    ...(moved === 'yes' && note && note.date > before.lastConfirmed ? { changeNote: note.note } : {}),
    labels,
    important: isImportant(labels),
    blocks,
    fromHash: before.hash,
    toHash: after.hash,
    ...(returned ? { returned } : {}),
  };
}

/** True when the extraction rules changed after the earlier text was last confirmed. */
export function acrossRuleChange(before: PageVersion, after: PageVersion, rulesChanged: string[]): boolean {
  return rulesChanged.some((moment) => before.lastConfirmed < moment && moment <= after.seen);
}

/**
 * Derives the wording changes of a page anew from its versions and keeps its
 * other events. What a person decided about a change stays as it was.
 */
export function rebuildChanges(
  versions: StoredVersion[],
  existing: StoredChange[],
  topic: TopicId,
  rulesChanged: string[],
  discarded: string[] = [],
): StoredChange[] {
  const held = new Set(existing.filter((change) => change.held).map((change) => change.id));
  const wording: StoredChange[] = [];
  let before = versions[0];
  versions.forEach((after, index) => {
    if (index === 0) return;
    const same = after.hash === before!.hash;
    const earlier = versions.slice(0, index).filter((version) => version !== before);
    const change = same || acrossRuleChange(before!, after, rulesChanged) ? null : wordingChange(before!, after, topic, earlier);
    if (change && !discarded.includes(change.id)) wording.push(held.has(change.id) ? { ...change, held: true } : change);
    // Two sources can hold the same text at overlapping times. The one that saw it last dates the next change.
    if (!same || after.lastConfirmed > before!.lastConfirmed) before = after;
  });
  return [...existing.filter((change) => change.kind !== 'wording'), ...wording];
}

/** The figures of a page that follow from its list of changes. */
export function countChanges(changes: StoredChange[]): Pick<PageState, 'changes' | 'lastChange' | 'held'> {
  const decided = changes.filter((change) => !change.held);
  const held = changes.length - decided.length;
  return { changes: decided.length, lastChange: decided.map((change) => change.before).sort().at(-1) ?? null, held: held || undefined };
}
