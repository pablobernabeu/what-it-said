import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { capture } from '../src/capture.ts';
import type { CaptureSummary } from '../src/capture.ts';
import type { ContentItem, PageResult } from '../src/fetch.ts';
import { PoliteClient, fetchPage } from '../src/fetch.ts';
import { decide } from '../src/held.ts';
import { rebuildAll } from '../src/rebuild.ts';
import { Store, readPages, safeName, versionFileName } from '../src/store.ts';

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  store = new Store(dir);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const answer = (path: string, body: string, updated: string | null = '2026-01-05T09:00:00+00:00', extra: Partial<ContentItem> = {}): PageResult => ({
  status: 'ok',
  item: { base_path: path, title: 'Sick pay', document_type: 'answer', schema_name: 'answer', public_updated_at: updated, details: { body }, ...extra },
});

/** One run at five past five on the given day. */
function run(day: string, pages: Record<string, PageResult | PageResult[]>, time = '05:05:00'): Promise<CaptureSummary> {
  let clock = Date.parse(`${day}T${time}Z`);
  return capture({
    store,
    pages: Object.keys(pages).map((path) => ({ path, topic: 'work' })),
    now: () => (clock += 1000),
    pause: async () => {},
    read: async (path) => {
      const result = pages[path]!;
      return Array.isArray(result) ? (result.length > 1 ? result.shift()! : result[0]!) : result;
    },
  });
}

const PAGE = '/statutory-sick-pay';

test('the first run is the baseline and a quiet day leaves the version files alone', async () => {
  const first = await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>You get £118.75 a week.</p>') });
  assert.deepEqual([first.ok, first.checked, first.changed], [true, 1, []]);
  const [version] = store.readVersions(PAGE);
  const file = join(dir, 'pages', 'statutory-sick-pay', 'versions', versionFileName(version!.seen));
  const modified = statSync(file).mtimeMs;

  await run('2026-12-17', { [PAGE]: answer(PAGE, '<p class="new">You get £118.75 a week.</p>') });
  assert.equal(statSync(file).mtimeMs, modified);
  assert.equal(store.readIndex()?.pages[0]?.lastConfirmed.slice(0, 10), '2026-12-17');
  assert.deepEqual(store.readRun('2026-12-17')?.changed, []);
  assert.deepEqual(store.readChanges(PAGE), []);
});

test('a change is stored with both wordings, its interval and the public date', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>You get £118.75 a week.</p>') });
  await run('2026-12-17', { [PAGE]: answer(PAGE, '<p>You get £118.75 a week.</p>') });
  const summary = await run('2026-12-18', { [PAGE]: answer(PAGE, '<p>You get £123.25 a week.</p>') });

  assert.deepEqual([summary.changed, summary.publicDateUnmoved], [[PAGE], 1]);
  const [change] = store.readChanges(PAGE);
  assert.equal(change?.kind, 'wording');
  assert.equal(change?.publicDateMoved, 'no');
  assert.equal(change?.source, 'govuk-content-api');
  assert.equal(change?.after.slice(0, 10), '2026-12-17');
  assert.equal(change?.id, `${PAGE}@${change?.before}`);
  const versions = store.readVersions(PAGE);
  assert.deepEqual(versions.map((version) => version.hash), [change?.fromHash, change?.toHash]);
  assert.equal(versions[0]?.lastConfirmed, change?.after);
  assert.deepEqual([store.readIndex()?.pages[0]?.versions, store.readIndex()?.pages[0]?.changes], [2, 1]);
});

test('a second run on the same day adds nothing and keeps the log of the first', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Old.</p>') });
  await run('2026-12-17', { [PAGE]: answer(PAGE, '<p>New words.</p>') });
  const again = await run('2026-12-17', { [PAGE]: answer(PAGE, '<p>New words.</p>') }, '06:30:00');
  assert.deepEqual(again.changed, []);
  assert.equal(store.readVersions(PAGE).length, 2);
  assert.equal(store.readChanges(PAGE).length, 1);
  const log = store.readRun('2026-12-17');
  assert.deepEqual(log?.changed, [PAGE]);
  assert.equal(log?.started.slice(11, 16), '05:05');
  assert.equal(log?.finished.slice(11, 16), '06:30');
});

test('a date that moves alone is noted and does not count for a later change', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Old.</p>') });
  const quiet = await run('2026-12-17', { [PAGE]: answer(PAGE, '<p>Old.</p>', '2026-12-17T01:00:00+00:00') });
  assert.deepEqual(quiet.changed, []);
  assert.equal(store.readIndex()?.pages[0]?.dateMovedAlone?.to, '2026-12-17T01:00:00Z');

  await run('2026-12-18', { [PAGE]: answer(PAGE, '<p>New.</p>', '2026-12-17T01:00:00+00:00') });
  await run('2026-12-19', { [PAGE]: answer(PAGE, '<p>New.</p>', '2026-12-19T01:00:00+00:00') });
  const [change] = store.readChanges(PAGE);
  assert.equal(change?.publicDateMoved, 'no');

  rebuildAll(store);
  assert.deepEqual(store.readChanges(PAGE), [change]);
});

test('a moved date, a new note and a missing date are told apart', async () => {
  const note = (date: string, text: string) => ({ details: { body: `<p>${text}</p>`, change_history: [{ public_timestamp: date, note: `About ${text}.` }] } });
  const day = '2026-01-05T09:00:00Z';
  await run('2026-12-16', { '/date': answer('/date', '<p>A</p>'), '/note': answer('/note', '', day, note('2026-01-05T09:00:00Z', 'A')), '/none': answer('/none', '<p>A</p>', null) });
  await run('2026-12-17', { '/date': answer('/date', '<p>B</p>', '2026-12-17T01:00:00Z'), '/note': answer('/note', '', day, note('2026-12-16T23:00:00Z', 'B')), '/none': answer('/none', '<p>B</p>', null) });
  assert.equal(store.readChanges('/date')[0]?.publicDateMoved, 'yes');
  assert.equal(store.readChanges('/note')[0]?.publicDateMoved, 'yes');
  assert.equal(store.readChanges('/note')[0]?.changeNote, 'About B.');
  assert.equal(store.readChanges('/none')[0]?.publicDateMoved, 'unknown');
});

test('reordering is a minor change, and another division into paragraphs is none', async () => {
  const [a, b] = ['You can apply on the website or by post.', 'You must give your National Insurance number.'];
  await run('2026-12-16', { [PAGE]: answer(PAGE, `<p>${a}</p><p>${b}</p>`) });
  await run('2026-12-17', { [PAGE]: answer(PAGE, `<p>${b}</p><p>${a}</p>`) });
  const summary = await run('2026-12-18', { [PAGE]: answer(PAGE, `<p>${b} ${a}</p>`) });
  assert.deepEqual(summary.changed, []);
  assert.deepEqual(store.readChanges(PAGE).map(({ important, blocks }) => [important, blocks.map((block) => block.op)]), [[false, ['moved']]]);
  assert.equal(store.readVersions(PAGE).length, 3);
});

test('a version keeps the moment at which GOV.UK had last sent the page out', async () => {
  const sent = (text: string, at: string): PageResult => answer(PAGE, `<p>${text}</p>`, undefined, { updated_at: at });
  await run('2026-12-16', { [PAGE]: sent('Old.', '2026-12-10T14:02:00+00:00') });
  await run('2026-12-17', { [PAGE]: sent('Old.', '2026-12-16T09:00:00+00:00') });
  await run('2026-12-18', { [PAGE]: sent('New.', '2026-12-17T16:57:00+00:00') });
  assert.deepEqual(store.readVersions(PAGE).map((version) => version.sentOutAt), ['2026-12-10T14:02:00Z', '2026-12-17T16:57:00Z']);
});

test('a version stored without the moment of sending learns it when that moment is older', async () => {
  const sent = (at: string): PageResult => answer(PAGE, '<p>Old.</p>', undefined, { updated_at: at });
  await run('2026-12-16', { [PAGE]: sent('2026-12-10T14:02:00Z') });
  const [first] = store.readVersions(PAGE);
  const { sentOutAt: _sentOutAt, ...without } = first!;
  store.writeVersion(without);
  await run('2026-12-17', { [PAGE]: sent('2026-12-16T09:00:00Z') });
  assert.equal(store.readVersions(PAGE)[0]!.sentOutAt, undefined, 'sent out after it was first seen');
  await run('2026-12-18', { [PAGE]: sent('2026-12-12T09:00:00Z') });
  assert.equal(store.readVersions(PAGE)[0]!.sentOutAt, '2026-12-12T09:00:00Z');
});

test('the return of an earlier wording is noted', async () => {
  for (const [day, text] of [['16', 'Old.'], ['17', 'New.'], ['18', 'Old.'], ['19', 'Other.']] as const) {
    await run(`2026-12-${day}`, { [PAGE]: answer(PAGE, `<p>${text}</p>`) });
  }
  const first = store.readVersions(PAGE)[0]!.seen;
  const returns = (): (string | undefined)[] => store.readChanges(PAGE).map((change) => change.returned);
  assert.deepEqual(returns(), [undefined, first, undefined]);
  rebuildAll(store);
  assert.deepEqual(returns(), [undefined, first, undefined]);
});

test('withdrawn, redirected, removed and restored pages are events', async () => {
  const live = answer(PAGE, '<p>Text.</p>');
  const item = (live as { item: ContentItem }).item;
  await run('2026-12-16', { [PAGE]: live });
  await run('2026-12-17', { [PAGE]: { status: 'withdrawn', item: { ...item, title: '[Withdrawn] Sick pay', withdrawn_notice: { explanation: '<p>Out of date.</p>' } } } });
  await run('2026-12-18', { [PAGE]: { status: 'redirected', to: '/new-page' } });
  assert.equal(store.readIndex()?.pages[0]?.redirectedTo, '/new-page');
  assert.equal(store.readIndex()?.pages[0]?.lastConfirmed.slice(0, 10), '2026-12-17');
  await run('2026-12-19', { [PAGE]: { status: 'removed' } });
  await run('2026-12-20', { [PAGE]: { status: 'removed' } });
  const summary = await run('2026-12-21', { [PAGE]: live });
  assert.deepEqual(summary.events, [{ path: PAGE, kind: 'restored' }]);
  const changes = store.readChanges(PAGE);
  assert.deepEqual(changes.map((change) => change.kind), ['restored', 'removed', 'redirected', 'withdrawn']);
  assert.equal(changes[3]?.changeNote, 'Out of date.');
  assert.equal(changes[2]?.redirectedTo, '/new-page');
  assert.equal(store.readVersions(PAGE).length, 1);
});

test('a page that is missing once and found on the second look is not removed', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Text.</p>') });
  const summary = await run('2026-12-17', { [PAGE]: [{ status: 'removed' }, answer(PAGE, '<p>Text.</p>')] });
  assert.deepEqual([summary.events, summary.failed], [[], []]);
});

test('many missing pages at once are a fault and not removals', async () => {
  const paths = Array.from({ length: 10 }, (_, number) => `/page-${number}`);
  const all = (make: (path: string) => PageResult) => Object.fromEntries(paths.map((path) => [path, make(path)]));
  await run('2026-12-16', all((path) => answer(path, '<p>Text.</p>')));
  const summary = await run('2026-12-17', all(() => ({ status: 'removed' })));
  assert.equal(summary.ok, false);
  assert.equal(summary.failed.length, 10);
  assert.match(summary.report, /^10 of 10 pages could not be read on 2026-12-17\.\n\n- `\/page-0`: not found/);
  assert.deepEqual(summary.events, []);
  assert.equal(store.readIndex()?.pages[0]?.status, 'live');
  assert.equal(store.readIndex()?.pages[0]?.failing?.since.slice(0, 10), '2026-12-17');
});

test('a page without text fails and its record stays as it was', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Text.</p>') });
  const summary = await run('2026-12-17', { [PAGE]: answer(PAGE, ' ') });
  assert.deepEqual(summary.failed, [{ path: PAGE, reason: 'no text found' }]);
  assert.equal(store.readIndex()?.pages[0]?.lastConfirmed.slice(0, 10), '2026-12-16');
});

test('new extraction rules start a new baseline without changes', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Old reading.</p>') });
  store.writeIndex({ ...store.readIndex()!, extractor: 0 });
  const summary = await run('2026-12-17', { [PAGE]: answer(PAGE, '<p>New reading.</p>') });
  assert.deepEqual(summary.changed, []);
  await run('2026-12-18', { [PAGE]: answer(PAGE, '<p>New reading, edited.</p>') });
  assert.equal(store.readChanges(PAGE).length, 1);
  rebuildAll(store);
  assert.equal(store.readChanges(PAGE).length, 1);
});

test('a run that broke off leaves nothing twice', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Old.</p>'), '/gone': answer('/gone', '<p>Text.</p>') });
  const index = store.readIndex()!;
  const second = { [PAGE]: answer(PAGE, '<p>New.</p>'), '/gone': { status: 'redirected', to: '/new' } as PageResult };
  await run('2026-12-17', second);
  store.writeIndex(index);
  const summary = await run('2026-12-18', second);
  assert.deepEqual([summary.changed, store.readVersions(PAGE).length, store.readChanges(PAGE).length, store.readChanges('/gone').length], [[], 2, 1, 1]);
  assert.deepEqual(store.readIndex()!.pages.map((page) => [page.status, page.versions, page.changes]), [['live', 2, 1], ['redirected', 1, 1]]);
});

test('a failed second run does not undo the first run of the day', async () => {
  const other = '/other';
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>Text.</p>'), [other]: { status: 'failed', reason: 'timed out' } });
  const again = await run('2026-12-16', { [PAGE]: { status: 'failed', reason: 'HTTP 503' }, [other]: { status: 'failed', reason: 'HTTP 503' } }, '06:30:00');
  assert.equal(again.ok, false);
  const log = store.readRun('2026-12-16');
  assert.deepEqual([log?.checked, log?.failed], [1, [{ path: other, reason: 'HTTP 503' }]]);
  assert.deepEqual(log?.runs?.map(({ checked, failed }) => [checked, failed]), [[1, 1], [0, 2]]);
});

const many = (count: number, make: (path: string, number: number) => PageResult): Record<string, PageResult> =>
  Object.fromEntries(Array.from({ length: count }, (_, number) => [`/page-${number}`, make(`/page-${number}`, number)]));

test('changes on too many pages at once are held back until somebody decides', async () => {
  const text = (path: string, notice = ''): PageResult => answer(path, `<p>The fee for ${path} is £10.</p>${notice}`);
  const notice = '<p>You must accept cookies if you want to go on.</p>';
  await run('2026-12-16', many(40, (path) => text(path)));
  const summary = await run('2026-12-17', many(40, (path) => text(path, notice)));
  assert.equal(summary.ok, true);
  assert.deepEqual([summary.changed.length, summary.held.length], [0, 40]);
  assert.match(summary.report, /^Changes of 2026-12-17 on 40 pages are held back.*npm run release-held -- 2026-12-17.*\n\n- `\/page-0`/s);
  assert.deepEqual([store.readVersions('/page-0').length, store.readChanges('/page-0')[0]?.held], [2, true]);
  assert.deepEqual([store.readIndex()?.pages[0]?.changes, store.readIndex()?.pages[0]?.held], [0, 1]);
  assert.deepEqual([store.readRun('2026-12-17')?.changed, store.readRun('2026-12-17')?.held?.length], [[], 40]);

  rebuildAll(store);
  assert.equal(store.readChanges('/page-0')[0]?.held, true, 'a rebuild keeps them back');
  assert.match((await run('2026-12-18', many(40, (path) => text(path, notice)))).report, /^Changes of 2026-12-17 on 40 pages/, 'the report repeats what is open');

  assert.deepEqual(decide(store, 'release', '2026-12-17', ['/page-0']), ['/page-0']);
  assert.equal(decide(store, 'discard', '2026-12-17').length, 39);
  assert.deepEqual(decide(store, 'discard', '2026-12-17'), []);
  rebuildAll(store);
  assert.deepEqual(store.readChanges('/page-0').map((change) => change.held), [undefined]);
  assert.deepEqual(store.readChanges('/page-1'), [], 'a rebuild does not bring back what was discarded');
  assert.equal(store.readVersions('/page-1').length, 2, 'the wording stays in the record');
  const log = store.readRun('2026-12-17');
  assert.deepEqual([log?.changed, log?.held, log?.discarded?.length], [['/page-0'], undefined, 39]);
  assert.equal((await run('2026-12-19', many(40, (path) => text(path, notice)))).report, '');
});

test('the same passage on more than ten pages is held back, and different edits are not', async () => {
  const pages = (count: number, edited: (number: number) => string): Record<string, PageResult> =>
    many(200, (path, number) => answer(path, `<p>About ${path}.</p>${number < count ? `<p>${edited(number)}</p>` : ''}`));
  await run('2026-12-16', pages(0, String));
  assert.equal((await run('2026-12-17', pages(15, (number) => `You must pay £${number} more.`))).held.length, 0);
  assert.equal((await run('2026-12-18', pages(11, () => 'Try the new service.'))).held.length, 15);
});

test('the report names redirects, withdrawals and great losses of text', async () => {
  const long = Array.from({ length: 20 }, (_, number) => `<p>Paragraph ${number} says what you must do and what you will get.</p>`).join('');
  const live = { '/old': answer('/old', '<p>Text.</p>'), '/cut': answer('/cut', long), '/kept': answer('/kept', '<p>Text.</p>'), '/new': answer('/new', '<p>Text.</p>') };
  await run('2026-12-16', live);
  const later: Record<string, PageResult> = { ...live, '/old': { status: 'redirected', to: '/elsewhere' }, '/cut': answer('/cut', '<p>Paragraph 1.</p>'), '/kept': { status: 'redirected', to: '/new#part' } };
  const { ok, report } = await run('2026-12-17', later);
  assert.equal(ok, true);
  assert.match(report, /`\/old` leads to `\/elsewhere`\. New entry: `\{"path": "\/elsewhere", "topic": "work"\}`/);
  assert.match(report, /`\/cut` lost 9\d%/);
  assert.doesNotMatch(report, /`\/kept` leads/, 'the record has the new address already');
  const next = await run('2026-12-18', later);
  assert.match(next.report, /^Pages that now lead to an address outside the record.*\n\n- `\/old`[^\n]*$/s, 'what is open stays in the report, and news does not');
});

/** A run with the real client on a simulated clock. `answerFor` gives the status of the answer, or null when none comes. */
async function simulatedRun(pages: number, answerFor: (path: string, clock: number) => number | null): Promise<{ summary: CaptureSummary; minutes: number }> {
  let clock = Date.parse('2026-12-16T05:23:00Z');
  const started = clock;
  const now = (): number => clock;
  const pause = async (ms: number): Promise<void> => void (clock += ms);
  const client = new PoliteClient({
    timeoutMs: 10_000, retryDelaysMs: [2_000, 8_000], now, sleep: pause,
    fetch: (async (url: string) => {
      const path = url.slice(url.lastIndexOf('/'));
      const status = answerFor(path, clock);
      clock += status === null ? 10_000 : 100;
      if (status === null) throw new DOMException('no answer', 'TimeoutError');
      return new Response(JSON.stringify((answer(path, '<p>Text.</p>') as { item: ContentItem }).item), { status });
    }) as unknown as typeof globalThis.fetch,
  });
  const summary = await capture({
    store, now, pause, pages: Array.from({ length: pages }, (_, number) => ({ path: `/page-${number}`, topic: 'work' })), read: (path, retry) => fetchPage(path, client, retry),
  });
  return { summary, minutes: (clock - started) / 60_000 };
}

test('an outage cannot make the run longer than its time, and what was read is stored', async () => {
  const unwell = (share: number, status: number | null) => (path: string) => (Number(path.slice(6)) % Math.round(1 / share) === 0 ? status : 200);
  for (const [share, status, unread] of [[0.1, 503, 33], [0.1, null, 33]] as const) {
    const { summary, minutes } = await simulatedRun(330, unwell(share, status));
    // A read that began in time may finish a little later.
    assert.ok(minutes < 21, `${minutes} minutes`);
    assert.equal(summary.failed.length, unread, 'every page that answered was read');
    assert.equal(store.readRun('2026-12-16')?.checked, 330 - unread);
  }
});

test('when nothing answers, the run ends in time with its log', async () => {
  const { summary, minutes } = await simulatedRun(330, () => null);
  assert.ok(minutes < 22, `${minutes} minutes`);
  assert.deepEqual([summary.ok, summary.checked, store.readRun('2026-12-16')?.failed.length], [false, 0, 330]);
  assert.match(summary.failed.at(-1)!.reason, /the time of the run was up/);
});

test('a page that stays unreadable is named after some days', async () => {
  const pages = many(40, (path) => answer(path, '<p>Text.</p>'));
  await run('2026-12-16', pages);
  const later: Record<string, PageResult> = { ...pages, '/page-3': { status: 'failed', reason: 'HTTP 500' } };
  assert.equal((await run('2026-12-17', later)).report, '');
  assert.match((await run('2026-12-20', later)).report, /^Pages that could not be read for 3 days or longer:\n\n- `\/page-3` since 2026-12-17: HTTP 500$/);
});

test('an outage that passes costs no page', async () => {
  const from = Date.parse('2026-12-16T05:24:00Z');
  const { summary } = await simulatedRun(330, (_path, clock) => (clock > from && clock < from + 3 * 60_000 ? 502 : 200));
  assert.deepEqual([summary.ok, summary.failed], [true, []]);
});

test('versions are stored with one block per line', async () => {
  await run('2026-12-16', { [PAGE]: answer(PAGE, '<p>One.</p><p>Two.</p>') });
  const folder = join(dir, 'pages', 'statutory-sick-pay', 'versions');
  const text = readFileSync(join(folder, readdirSync(folder)[0]!), 'utf8');
  assert.match(text, /\n {4}\{"kind":"paragraph","text":"One."\},\n {4}\{"kind":"paragraph","text":"Two."\}\n {2}\]\n\}\n$/);
});

test('folder names are safe, short and distinct', () => {
  assert.equal(safeName('/guidance/adjusted-net-income'), 'guidance__adjusted-net-income');
  const long = `/government/publications/${'a-long-title-'.repeat(12)}`;
  assert.ok(safeName(`${long}x`).length <= 90);
  assert.notEqual(safeName(`${long}x`), safeName(`${long}y`));
});

test('the list of pages is sound', () => {
  const { topics, pages } = readPages();
  const known = new Set<string>(topics.map((topic) => topic.id));
  assert.equal(topics.length, 8);
  assert.equal(new Set(pages.map((page) => page.path)).size, pages.length);
  assert.equal(new Set(pages.map((page) => safeName(page.path))).size, pages.length);
  for (const page of pages) {
    assert.match(page.path, /^\/[a-z0-9/-]+$/i);
    assert.ok(known.has(page.topic), page.path);
  }
});
