/**
 * GOV.UK's change history, kept whole from the daily readings on. A note read
 * today can belong to an edit that fell between two archived copies months
 * ago, whose web pages showed no notes, and the site shows it beside that
 * change. Keeping the history must leave every stored wording, its address and
 * the changes as they were.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { hashBlocks } from '../src/blocks.ts';
import { capture } from '../src/capture.ts';
import { EXTRACTOR_VERSION, extractPage } from '../src/extract.ts';
import type { ContentItem, PageResult } from '../src/fetch.ts';
import { countChanges, rebuildChanges } from '../src/history.ts';
import { rebuildAll } from '../src/rebuild.ts';
import { dateLine } from '../src/site/major-update.ts';
import { notesBetween, notesOf, readRecord } from '../src/site/record.ts';
import { versionAddresses } from '../src/site/paths.ts';
import { keepNotes, safeName, Store } from '../src/store.ts';
import type { StoredVersion } from '../src/store.ts';
import type { ChangeNote, KeptNote } from '../src/types.ts';
import { item } from './fixtures.ts';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  store = new Store(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const [A, B, C] = [
  { date: '2026-04-05T23:01:01Z', note: 'Rates for 2026 to 2027 added.' },
  { date: '2025-04-07T09:00:00Z', note: 'Rates for 2025 to 2026 added.' },
  { date: '2026-12-17T12:00:00Z', note: 'Contact details updated.' },
];

test('a note stays once read, is marked when the history no longer holds it, and loses the mark when it returns', () => {
  const first = keepNotes([], [A, B], '2026-12-16T05:30:00Z');
  assert.deepEqual(first, [{ ...A, firstSeen: '2026-12-16T05:30:00Z' }, { ...B, firstSeen: '2026-12-16T05:30:00Z' }]);
  assert.deepEqual(keepNotes(first, [B, A], '2026-12-17T05:30:00Z'), first, 'a quiet reading changes nothing');

  const reworded = { ...B, note: 'Rates for 2025 to 2026 have been added.' };
  const later = keepNotes(first, [C, A, reworded], '2026-12-18T05:30:00Z');
  assert.deepEqual(later, [
    { ...C, firstSeen: '2026-12-18T05:30:00Z' },
    { ...A, firstSeen: '2026-12-16T05:30:00Z' },
    { ...B, firstSeen: '2026-12-16T05:30:00Z', goneBy: '2026-12-18T05:30:00Z' },
    { ...reworded, firstSeen: '2026-12-18T05:30:00Z' },
  ]);
  assert.deepEqual(keepNotes(later, [C, A, reworded], '2026-12-19T05:30:00Z'), later, 'the first reading without a note stays the one named');
  assert.equal(keepNotes(later, [C, A, B, reworded], '2026-12-20T05:30:00Z').find((note) => note.note === B.note)?.goneBy, undefined);
});

test('the whole change history is read, newest first, and the newest note stays the one stored before', () => {
  const detailed = item('detailed-guide');
  const page = extractPage(detailed);
  const history = detailed.details.change_history as { public_timestamp: string; note: string }[];
  assert.equal(page.changeHistory?.length, history.length);
  assert.deepEqual(page.latestChangeNote, page.changeHistory?.[0]);
  assert.ok(page.changeHistory!.every((note, index, all) => index === 0 || all[index - 1]!.date >= note.date));

  // Two notes of one moment keep the order of the source, so that the newest note is the same as before.
  const twice = extractPage({ ...detailed, details: { ...detailed.details, change_history: [{ public_timestamp: A.date, note: 'First.' }, { public_timestamp: A.date, note: 'Second.' }, { public_timestamp: A.date, note: 'First.' }] } });
  assert.deepEqual(twice.changeHistory?.map(({ note }) => note), ['First.', 'Second.']);
  assert.equal(twice.latestChangeNote?.note, 'First.');

  // An entry without any history is told apart from an empty history.
  assert.equal(extractPage(item('guide')).changeHistory, null);
  assert.deepEqual(extractPage({ ...detailed, details: { ...detailed.details, change_history: [] } }).changeHistory, []);
});

test('the notes beside a change are those dated between its readings, and those the record held before', () => {
  const kept: KeptNote[] = [{ ...C, firstSeen: '2026-12-18T05:30:00Z', goneBy: '2026-12-19T05:30:00Z' }];
  const version = { latestChangeNote: A, closing: { publicUpdatedAt: null, latestChangeNote: B } } as StoredVersion;
  const notes = notesOf(kept, [version, { latestChangeNote: C } as StoredVersion], { latestChangeNote: A });
  assert.deepEqual(notes, [{ ...C, goneBy: '2026-12-19T05:30:00Z' }, A, B]);

  const between = (after: string, before: string, changeNote?: string): ChangeNote[] => notesBetween(notes, { after, before, changeNote });
  assert.deepEqual(between('2025-01-01T00:00:00Z', '2026-12-31T00:00:00Z'), [B, A, { ...C, goneBy: '2026-12-19T05:30:00Z' }]);
  assert.deepEqual(between(A.date, '2026-12-01T00:00:00Z'), [], 'a note of the moment the earlier wording was last seen belongs to it');
  assert.deepEqual(between('2026-03-11T10:00:00Z', A.date), [A], 'a note of the moment the new wording was first seen belongs to the change');
  assert.deepEqual(between('2026-03-11T10:00:00Z', '2026-04-05T23:00:00Z', A.note), [A], 'the change’s own note counts though dated a little later');
});

test('a later note that repeats the words of a change’s own note does not stand beside that change', () => {
  const words = 'Updated to reflect Statement of Changes HC 1333';
  const first = { date: '2025-11-11T09:00:00Z', note: words };
  const repeat = { date: '2026-01-08T09:00:00Z', note: words };
  const change = { after: '2025-11-10T05:00:00Z', before: '2025-11-12T05:00:00Z', changeNote: words };
  assert.deepEqual(notesBetween([first, repeat], change), [first]);
  const early = { ...change, before: '2025-11-11T08:00:00Z' };
  assert.deepEqual(notesBetween([first, repeat], early), [first], 'the own note dated up to a day ahead still counts');
  assert.deepEqual(notesBetween([repeat], early), [], 'but not one dated weeks ahead');
});

/** One run of the capture at the given time, reading the given entries. */
function run(at: string, items: ContentItem[]): ReturnType<typeof capture> {
  let clock = Date.parse(at);
  const byPath = new Map(items.map((entry) => [entry.base_path, entry]));
  return capture({
    store,
    pages: items.map((entry) => ({ path: entry.base_path, topic: 'tax' })),
    now: () => (clock += 1000),
    pause: async () => {},
    read: async (path): Promise<PageResult> => ({ status: 'ok', item: byPath.get(path)! }),
  });
}

/** The guide of the fixtures, Blind Person’s Allowance, with the table of the year before. */
function yearBefore(guide: ContentItem): ContentItem {
  const parts = (guide.details.parts as { title: string; body: string }[]).map((part) => ({
    ...part,
    body: part.body.replace('<td>2025 to 2026</td>', '<td>2024 to 2025</td>').replace('£3,130', '£3,070').replace('<td>2026 to 2027</td>', '<td>2025 to 2026</td>').replace('£3,250', '£3,130'),
  }));
  return { ...guide, details: { ...guide.details, parts } };
}

/**
 * Two copies from Common Crawl, written as the back-fill writes them: the
 * table of 2025 to 2026 in March, that of 2026 to 2027 from April to November.
 * The web pages of guides show no notes, so neither copy holds one.
 */
function backfill(guide: ContentItem): StoredVersion[] {
  const path = guide.base_path;
  const copy = (entry: ContentItem, seen: string, lastConfirmed: string): StoredVersion => {
    const { title, documentType, publicUpdatedAt, blocks } = extractPage(entry);
    return { path, title, documentType, source: 'common-crawl', seen, lastConfirmed, publicUpdatedAt, latestChangeNote: null, hash: hashBlocks(blocks), blocks };
  };
  const versions = [copy(yearBefore(guide), '2026-03-11T10:00:00Z', '2026-03-11T10:00:00Z'), copy(guide, '2026-04-12T14:00:00Z', '2026-11-16T10:00:00Z')];
  for (const version of versions) store.writeVersion(version);
  const changes = rebuildChanges(versions, [], 'tax', []);
  store.writeChanges(path, changes);
  const [first, last] = [versions[0]!, versions[1]!];
  store.writeIndex({
    updated: last.lastConfirmed, extractor: EXTRACTOR_VERSION, rulesChanged: [],
    pages: [{
      path, topic: 'tax', title: last.title, documentType: last.documentType, status: 'live', firstSeen: first.seen, seen: last.seen, lastConfirmed: last.lastConfirmed,
      hash: last.hash, publicUpdatedAt: last.publicUpdatedAt, latestChangeNote: null, versions: 2, ...countChanges(changes),
    }],
  });
  return versions;
}

/** Every file of a page apart from its notes, with its content. */
function pageFiles(path: string): Map<string, string> {
  const folder = join(dir, 'pages', safeName(path));
  const names = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.json') && name !== 'notes.json');
  return new Map(names.map((name) => [name, readFileSync(join(folder, name), 'utf8')]));
}

test('a daily reading keeps the whole history, and a note inside an earlier back-filled interval stands beside that change', async () => {
  const guide = item('guide');
  const path = guide.base_path;
  const withHistory = (history: ChangeNote[]): ContentItem => ({
    ...guide,
    details: { ...guide.details, change_history: history.map(({ date, note }) => ({ public_timestamp: date, note })) },
  });
  // An answer whose entry has no history: it must get no file of notes.
  const answer: ContentItem = { base_path: '/vat-rates', title: 'VAT rates', document_type: 'answer', schema_name: 'answer', public_updated_at: '2014-12-12T14:55:23Z', details: { body: '<p>The standard rate is 20%.</p>' } };

  const versions = backfill(guide);
  const [archived] = store.readChanges(path);
  assert.deepEqual([archived?.source, archived?.after, archived?.before, archived?.publicDateMoved], ['common-crawl', '2026-03-11T10:00:00Z', '2026-04-12T14:00:00Z', 'no']);
  const files = pageFiles(path);
  const addresses = versionAddresses(path, versions.map((version) => version.seen));

  // The notes are made up for the test, since the fixture holds no history. A is dated inside the interval, B before it.
  const first = await run('2026-12-16T05:23:00Z', [withHistory([A, B]), answer]);
  assert.deepEqual([first.ok, first.changed], [true, []]);
  const notesFile = join(dir, 'pages', safeName(path), 'notes.json');
  const firstSeen = store.readNotes(path)[0]?.firstSeen;
  assert.match(firstSeen ?? '', /^2026-12-16T05:23:\d\dZ$/);
  assert.deepEqual(store.readNotes(path), [{ ...A, firstSeen }, { ...B, firstSeen }]);
  assert.equal(readFileSync(notesFile, 'utf8').split('\n').length, 5, 'one line for each note');
  assert.ok(!existsSync(join(dir, 'pages', safeName(answer.base_path), 'notes.json')));
  assert.deepEqual(store.readIndex()?.pages.find((state) => state.path === path)?.latestChangeNote, A);

  // The stored wordings, their addresses and the changes are as they were.
  assert.deepEqual(pageFiles(path), files);
  assert.deepEqual(versionAddresses(path, store.readVersions(path).map((version) => version.seen)), addresses);

  const entry = readRecord(store).changes.find(({ change }) => change.id === archived!.id)!;
  assert.deepEqual(entry.notes, [A]);
  const text = [...dateLine(entry).markup.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].map(([, inner]) => inner!.replace(/<[^>]+>/g, ''));
  assert.deepEqual(text, [
    'In GOV.UK’s data, the date of the last major update was 16 February 2016 before and after. The page shows no date.',
    'GOV.UK’s note of 6 April 2026: Rates for 2026 to 2027 added.',
  ]);

  // A quiet day leaves the notes alone.
  const written = statSync(notesFile).mtimeMs;
  await run('2026-12-17T05:23:00Z', [withHistory([A, B]), answer]);
  assert.equal(statSync(notesFile).mtimeMs, written);

  // A new note and a removed one, while the wording stays the same.
  await run('2026-12-18T05:23:00Z', [withHistory([C, A]), answer]);
  const kept = store.readNotes(path);
  assert.deepEqual(kept.map(({ note, firstSeen: seen, goneBy }) => [note, seen.slice(0, 10), goneBy?.slice(0, 10)]), [
    [C.note, '2026-12-18', undefined], [A.note, '2026-12-16', undefined], [B.note, '2026-12-16', '2026-12-18'],
  ]);
  assert.deepEqual(pageFiles(path), files);

  // An entry that lacks the history altogether says nothing about the notes.
  await run('2026-12-19T05:23:00Z', [guide, answer]);
  assert.deepEqual(store.readNotes(path), kept);

  // A rebuild derives the same changes, since notes are not stored with them.
  rebuildAll(store);
  assert.deepEqual(pageFiles(path), files);
});

test('a record without any notes file still gives the notes that its readings stored', async () => {
  const detailed = item('detailed-guide');
  await run('2026-12-16T05:23:00Z', [detailed]);
  rmSync(join(dir, 'pages', safeName(detailed.base_path), 'notes.json'));
  const [page] = readRecord(store).pages;
  assert.deepEqual(page?.kept, []);
  assert.equal(page?.state.latestChangeNote?.date, extractPage(detailed).latestChangeNote?.date);
});
