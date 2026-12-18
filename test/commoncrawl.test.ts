import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { CommonCrawl, SlowReader, Stopped, pageOf, parseBlock, parseSummary } from '../src/commoncrawl.ts';
import type { ReaderOptions } from '../src/commoncrawl.ts';

const indexLine = (key: string, timestamp: string, fields: Record<string, string> = {}): string =>
  `${key} ${timestamp} ${JSON.stringify({ url: 'https://www.gov.uk/', status: '200', length: '21601', offset: '740486784', filename: 'crawl-data/a.warc.gz', ...fields })}`;

const inFuture = (): number => Date.now() + 60_000;
const answering = (answer: (url: string, init: RequestInit) => Response): typeof globalThis.fetch =>
  (async (url: string, init: RequestInit) => answer(url, init)) as unknown as typeof globalThis.fetch;
const quick = (answer: (url: string, init: RequestInit) => Response): ReaderOptions => ({ spacingMs: 0, busyWaitsMs: [0, 0], fetch: answering(answer) });

test('index lines give the time, the path and the place of a copy', () => {
  const block = [
    indexLine('uk,gov)/pip', '20261108082351'),
    indexLine('uk,gov)/pip/', '20261109082351', { status: '301', truncated: 'length' }),
    indexLine('uk,gov)/pip/eligibility', '20261108082351'),
    indexLine('uk,gov)/pip?step=2', '20261108082351'),
    indexLine('uk,gov,service)/pip', '20261108082351'),
  ].join('\n');
  assert.deepEqual(parseBlock(block, 'CC-MAIN-2026-47', new Set(['/pip'])), [
    { time: '2026-11-08T08:23:51Z', path: '/pip', crawl: 'CC-MAIN-2026-47', file: 'crawl-data/a.warc.gz', offset: 740486784, length: 21601, status: 200 },
    { time: '2026-11-09T08:23:51Z', path: '/pip', crawl: 'CC-MAIN-2026-47', file: 'crawl-data/a.warc.gz', offset: 740486784, length: 21601, status: 301, truncated: 'length' },
  ]);
});

test('lines of the summary that were cut off are left out', () => {
  assert.deepEqual(parseSummary('uk,gov)/a 20261108082351\tcdx-00290.gz\t100\t50\t7\nuk,gov)/b 2026'), [{ key: 'uk,gov)/a', file: 'cdx-00290.gz', offset: 100, length: 50 }]);
});

test('the page of a record stands behind two sets of headers', () => {
  const record = gzipSync('WARC/1.0\r\nWARC-Type: response\r\n\r\nHTTP/1.1 200\r\ncontent-type: text/html\r\n\r\n<p>£20\r\n\r\nmore</p>\r\n\r\n');
  assert.equal(pageOf(record).trimEnd(), '<p>£20\r\n\r\nmore</p>');
  assert.throws(() => pageOf(gzipSync('nothing')), /not a record/);
});

test('a refusal ends the run at the first request', async () => {
  for (const status of [403, 429]) {
    const reader = new SlowReader(inFuture(), quick(() => new Response('', { status })));
    await assert.rejects(reader.get('https://data.commoncrawl.org/x'), Stopped);
    assert.equal(reader.requests, 1);
  }
});

test('a busy server is asked again, and left alone after the third time', async () => {
  let answers = 0;
  const recovering = new SlowReader(inFuture(), quick(() => (++answers === 1 ? new Response('', { status: 503 }) : new Response('text'))));
  assert.equal((await recovering.get('https://data.commoncrawl.org/x')).toString(), 'text');
  const busy = new SlowReader(inFuture(), quick(() => new Response('', { status: 503 })));
  await assert.rejects(busy.get('https://data.commoncrawl.org/x'), Stopped);
  assert.equal(busy.requests, 3);
});

test('requests are spaced out, name no person and end with the time of the run', async () => {
  let clock = 0;
  const starts: number[] = [];
  const reader = new SlowReader(3_000, {
    spacingMs: 1_300,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    fetch: answering((_url, { headers }) => {
      assert.doesNotMatch((headers as Record<string, string>)['user-agent']!, /@|mailto|https?:/);
      starts.push(clock);
      return new Response('');
    }),
  });
  await assert.rejects(async () => {
    for (;;) await reader.get('https://data.commoncrawl.org/x');
  }, Stopped);
  assert.deepEqual(starts, [0, 1_300, 2_600, 3_900]);
});

/** A crawl whose sorted index holds GOV.UK between many other sites. */
function simulatedCrawl() {
  const blocks = [
    { key: 'uk,gov)/a', lines: [indexLine('uk,gov)/a', '20260105000000'), indexLine('uk,gov)/pension-credit', '20260106000000')] },
    { key: 'uk,gov)/pip', lines: [indexLine('uk,gov)/pip', '20260107000000'), indexLine('uk,gov)/vat-rates', '20260108000000')] },
    { key: 'uk,gov)/visa-fees', lines: [indexLine('uk,gov)/visa-fees', '20260109000000')] },
  ].map((block) => ({ ...block, bytes: gzipSync(`${block.lines.join('\n')}\n`) }));
  let offset = 0;
  const own = blocks.map(({ key, bytes }) => {
    offset += bytes.length;
    return `${key} 20260105000000\tcdx-00001.gz\t${offset - bytes.length}\t${bytes.length}\t1`;
  });
  const others = (host: string): string[] => Array.from({ length: 4_000 }, (_, i) => `${host})/page-${String(i).padStart(5, '0')} 20260105000000\tcdx-00000.gz\t${i}\t10\t1`);
  const files: Record<string, Buffer> = {
    'cluster.idx': Buffer.from(`${[...others('com,example'), ...own, ...others('uk,gov,service')].join('\n')}\n`),
    'cdx-00001.gz': Buffer.concat(blocks.map((block) => block.bytes)),
  };
  const asked: string[] = [];
  const answer = (url: string, init: RequestInit): Response => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    const file = files[name]!;
    asked.push(name);
    if (init.method === 'HEAD') return new Response('', { headers: { 'content-length': String(file.length) } });
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec((init.headers as Record<string, string>).range!)!;
    return new Response(new Uint8Array(file.subarray(Number(from), Number(to) + 1)), { status: 206 });
  };
  return { asked, answer };
}

test('pages are found in the index by reading only small pieces of it, once', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-'));
  const { asked, answer } = simulatedCrawl();
  const source = new CommonCrawl(dir, new SlowReader(inFuture(), quick(answer)));
  await source.search('CC-MAIN-2026-04', new Set(['/pension-credit', '/vat-rates']));
  assert.deepEqual(source.knownCaptures().map(({ path, time }) => [path, time]), [
    ['/pension-credit', '2026-01-06T00:00:00Z'], ['/vat-rates', '2026-01-08T00:00:00Z'],
  ]);
  assert.equal(asked.filter((name) => name === 'cdx-00001.gz').length, 2, 'the block without a wanted page is not read');
  const before = asked.length;
  await source.search('CC-MAIN-2026-04', new Set(['/pension-credit', '/vat-rates']));
  assert.equal(asked.length, before);
  rmSync(dir, { recursive: true, force: true });
});
