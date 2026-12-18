import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { Collector, build, candidates, choose, versionsFrom, wholeAddresses } from '../src/backfill.ts';
import type { Candidate, Sighting } from '../src/backfill.ts';
import { CommonCrawl, SlowReader, Stopped } from '../src/commoncrawl.ts';
import type { Capture } from '../src/commoncrawl.ts';
import { rebuildChanges, wordingChange } from '../src/history.ts';
import { extractWebPage } from '../src/page-html.ts';
import { Store } from '../src/store.ts';
import type { PageState, StoredVersion } from '../src/store.ts';

const PATH = '/vat-rates';
const PUBLISHED = '2025-01-01T00:00:00Z';

const copyOf = (time: string, path = PATH): Capture => ({
  time, path, crawl: `CC-MAIN-${time.slice(0, 7)}`, file: `${time}.warc.gz`, offset: 10, length: 20, status: 200,
});

const webPage = (text: string, published = PUBLISHED): string =>
  `<meta name="govuk:format" content="answer"><meta name="govuk:public-updated-at" content="${published}">` +
  `<main><h1>VAT rates</h1><div class="gem-c-govspeak"><p>${text}</p></div></main>`;

const sighting = (time: string, text: string, published?: string): Sighting => ({ copy: copyOf(time), page: extractWebPage(webPage(text, published)) });

const daily = (fields: Partial<StoredVersion> = {}): StoredVersion => ({
  path: PATH, title: 'VAT rates', documentType: 'answer', source: 'govuk-content-api', seen: '2026-12-16T05:00:00Z',
  lastConfirmed: '2026-12-16T05:00:00Z', publicUpdatedAt: PUBLISHED, latestChangeNote: null, hash: 'daily',
  blocks: [{ kind: 'heading', level: 1, text: 'VAT rates' }, { kind: 'paragraph', text: 'The rate is 30%.' }], ...fields,
});

test('copies with the same text become one version with its first and last sighting', () => {
  const versions = versionsFrom(PATH, [
    sighting('2026-01-05T00:00:00Z', 'The rate is 10%.'),
    sighting('2026-02-05T00:00:00Z', 'The rate is 10%.'),
    sighting('2026-03-05T00:00:00Z', 'The rate is 10%.'),
    sighting('2026-05-05T00:00:00Z', 'The rate is 20%.'),
  ]);
  assert.deepEqual(versions.map(({ seen, lastConfirmed, source }) => [seen.slice(0, 10), lastConfirmed.slice(0, 10), source]), [
    ['2026-01-05', '2026-03-05', 'common-crawl'], ['2026-05-05', '2026-05-05', 'common-crawl'],
  ]);
  assert.deepEqual(versions[0]?.warc?.map((place) => place.time), ['2026-01-05T00:00:00Z', '2026-03-05T00:00:00Z']);
  assert.deepEqual(Object.keys(versions[1]!.warc![0]!), ['time', 'path', 'crawl', 'file', 'offset', 'length']);

  const change = wordingChange(versions[0]!, versions[1]!, 'tax');
  assert.deepEqual([change?.after, change?.before, change?.source, change?.publicDateMoved], [
    '2026-03-05T00:00:00Z', '2026-05-05T00:00:00Z', 'common-crawl', 'no',
  ]);
});

test('a public date that moved while the wording stood still does not count for the next change', () => {
  const versions = versionsFrom(PATH, [
    sighting('2026-01-05T00:00:00Z', 'The rate is 10%.'),
    sighting('2026-02-05T00:00:00Z', 'The rate is 10%.', '2026-01-20T00:00:00Z'),
    sighting('2026-03-05T00:00:00Z', 'The rate is 20%.', '2026-01-20T00:00:00Z'),
  ]);
  assert.equal(wordingChange(versions[0]!, versions[1]!, 'tax')?.publicDateMoved, 'no');
});

test('the change from the last copy to the daily record is marked as coming from the crawl', () => {
  const [copied] = versionsFrom(PATH, [sighting('2026-11-05T00:00:00Z', 'The rate is 10%.')]);
  // The API holds notes that web pages do not show, so a note on one side only is no evidence.
  const change = wordingChange(copied!, daily({ latestChangeNote: { date: PUBLISHED, note: 'New rates.' } }), 'tax');
  assert.equal(change?.source, 'common-crawl');
  assert.equal(change?.publicDateMoved, 'no');
});

test('the source that saw a wording last dates the change that follows', () => {
  const [old, latest] = versionsFrom(PATH, [
    sighting('2026-03-09T00:00:00Z', 'The rate is 10%.'), sighting('2026-03-14T00:00:00Z', 'The rate is 10%.'), sighting('2026-04-14T00:00:00Z', 'The rate is 20%.'),
  ]);
  const overlapping: StoredVersion = { ...old!, source: 'govuk-content-api', seen: '2026-03-10T00:00:00Z', lastConfirmed: '2026-03-10T00:00:00Z' };
  const changes = rebuildChanges([old!, overlapping, latest!], [], 'tax', []);
  assert.deepEqual(changes.map(({ after, before, source }) => [after.slice(0, 10), before.slice(0, 10), source]), [['2026-03-14', '2026-04-14', 'common-crawl']]);
});

test('a guide can be read whole under its own address and that of its first part', () => {
  const guide = daily({ path: '/pip', documentType: 'guide', blocks: [{ kind: 'heading', text: 'PIP' }, { kind: 'part', text: 'What PIP’s for' }, { kind: 'part', text: 'Eligibility' }] });
  assert.deepEqual(wholeAddresses(guide), ['/pip', '/pip/what-pips-for']);
  assert.deepEqual(wholeAddresses(daily()), [PATH]);
});

const state = (path = PATH, documentType = 'answer'): PageState => ({
  path, topic: 'tax', title: 'VAT rates', documentType, status: 'live', firstSeen: daily().seen, seen: daily().seen, lastConfirmed: daily().seen,
  hash: 'daily', publicUpdatedAt: PUBLISHED, latestChangeNote: null, versions: 1, changes: 0, lastChange: null,
});

test('only complete copies from before the daily record are candidates', () => {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  const store = new Store(dir);
  store.writeVersion(daily());
  const copies = [
    copyOf('2026-02-05T00:00:00Z'), copyOf('2026-01-05T00:00:00Z'), copyOf('2026-12-17T00:00:00Z'), copyOf('2025-01-01T00:00:00Z'),
    copyOf('2026-01-05T00:00:00Z', '/other'), { ...copyOf('2026-03-05T00:00:00Z'), status: 301 }, { ...copyOf('2026-04-05T00:00:00Z'), truncated: 'length' },
  ];
  assert.deepEqual(candidates(store, [state()], copies).map((found) => found.copies.map((copy) => copy.time.slice(0, 7))), [['2026-01', '2026-02']]);
  assert.deepEqual(candidates(store, [state(PATH, 'transaction')], copies), []);
  rmSync(dir, { recursive: true, force: true });
});

test('a copy from the day of the first daily reading is no candidate, so that no wording address moves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  const store = new Store(dir);
  store.writeVersion(daily());
  const copies = [copyOf('2026-12-16T01:00:00Z'), copyOf('2026-12-15T23:59:00Z')];
  assert.deepEqual(candidates(store, [state()], copies).map((found) => found.copies.map((copy) => copy.time)), [['2026-12-15T23:59:00Z']]);
  rmSync(dir, { recursive: true, force: true });
});

test('marked pages are chosen before pages with more copies', () => {
  const candidate = (path: string, months: number): Candidate => ({
    state: state(path), copies: Array.from({ length: months }, (_, month) => copyOf(`2026-0${month + 1}-05T00:00:00Z`, path)),
  });
  const chosen = choose([candidate('/a', 2), candidate('/b', 5), candidate('/c', 1)], new Set(['/c']), 2);
  assert.deepEqual(chosen.map((entry) => entry.state.path), ['/c', '/b']);
});

/** A source whose files hold the given texts, one copy a day from 1 March 2026. */
function simulatedSource(texts: string[], status = 206) {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  const dayOf = (index: number): string => new Date(Date.UTC(2026, 2, index + 1)).toISOString().replace('.000Z', 'Z');
  const copies = texts.map((_, index) => copyOf(dayOf(index)));
  const asked: number[] = [];
  const answer = (async (url: string) => {
    const index = copies.findIndex((copy) => url.endsWith(copy.file));
    asked.push(index + 1);
    return new Response(gzipSync(`WARC/1.0\r\n\r\nHTTP/1.1 200\r\n\r\n${webPage(texts[index]!)}`), { status });
  }) as unknown as typeof globalThis.fetch;
  const source = new CommonCrawl(join(dir, 'cache'), new SlowReader(Date.now() + 60_000, { spacingMs: 0, busyWaitsMs: [], fetch: answer }));
  return { dir, asked, copies, source };
}

test('the widest open stretch of all pages is read first', async () => {
  const { dir, asked, copies, source } = simulatedSource(Array.from({ length: 200 }, (_, day) => `The rate is ${day < 3 || day > 120 ? 10 : 20}%.`));
  const [short, long] = [copies.slice(0, 10), copies.slice(10, 200)];
  await new Collector(source).run([{ state: state('/short'), copies: short }, { state: state('/long'), copies: long }]);
  assert.deepEqual(asked.slice(0, 4), [1, 10, 11, 200]);
  assert.ok(asked[4]! > 90 && asked[4]! < 120, `days read: ${asked.join(' ')}`);
  assert.ok(asked.includes(3) && asked.includes(4) && asked.includes(121) && asked.includes(122), `days read: ${asked.join(' ')}`);
  rmSync(dir, { recursive: true, force: true });
});

test('a long stretch without a change is looked into as well, and a short one is not', async () => {
  const { dir, asked, copies, source } = simulatedSource(Array.from({ length: 100 }, () => 'The rate is 10%.'));
  await new Collector(source).run([{ state: state(), copies }]);
  assert.deepEqual(asked.sort((a, b) => a - b), [1, 25, 50, 75, 100]);
  rmSync(dir, { recursive: true, force: true });
});

test('a change is narrowed down to neighbouring copies with few requests', async () => {
  const texts = Array.from({ length: 32 }, (_, day) => `The rate is ${day < 20 ? 10 : 20}%.`);
  const { dir, asked, copies, source } = simulatedSource(texts);
  await new Collector(source).run([{ state: state(), copies }]);
  assert.ok(asked.includes(20) && asked.includes(21), `days read: ${asked.join(' ')}`);
  assert.ok(asked.length <= 8, `days read: ${asked.join(' ')}`);
  const before = asked.length;
  await new Collector(source).run([{ state: state(), copies }]);
  assert.equal(asked.length, before, 'a second run reads the cache');
  rmSync(dir, { recursive: true, force: true });
});

test('the versions of the cache lead up to the daily record and can be built again', async () => {
  const { dir, copies, source } = simulatedSource(['The rate is 10%.', 'The rate is 10%.', 'The rate is 20%.']);
  const found = [{ state: state(), copies }];
  await new Collector(source).run(found);
  const store = new Store(join(dir, 'data'));
  store.writeVersion(daily());
  store.writeIndex({ updated: daily().seen, extractor: 1, rulesChanged: [], pages: [state()] });
  for (let round = 0; round < 2; round++) build(source, store, found);
  assert.deepEqual(store.readVersions(PATH).map(({ source: from, seen }) => [from, seen.slice(0, 10)]), [
    ['common-crawl', '2026-03-01'], ['common-crawl', '2026-03-03'], ['govuk-content-api', '2026-12-16'],
  ]);
  assert.deepEqual(store.readChanges(PATH).map(({ after, before }) => [after.slice(0, 10), before.slice(0, 10)]), [
    ['2026-03-03', '2026-12-16'], ['2026-03-02', '2026-03-03'],
  ]);
  const page = store.readIndex()?.pages[0];
  assert.deepEqual([page?.versions, page?.changes, page?.firstSeen], [3, 2, '2026-03-01T00:00:00Z']);

  build(new CommonCrawl(join(dir, 'empty')), store, found);
  assert.equal(store.readVersions(PATH).length, 3, 'an empty cache deletes nothing');
  rmSync(dir, { recursive: true, force: true });
});

test('a refusal ends the collection at once', async () => {
  const { dir, asked, copies, source } = simulatedSource(['a', 'b', 'c'], 403);
  await assert.rejects(new Collector(source).run([{ state: state(), copies }]), Stopped);
  assert.equal(asked.length, 1);
  rmSync(dir, { recursive: true, force: true });
});
