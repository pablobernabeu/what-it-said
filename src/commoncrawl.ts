/**
 * Finds and downloads copies of GOV.UK pages in the crawls of Common Crawl.
 *
 * Common Crawl publishes about one crawl a month as plain files that anybody
 * may read in pieces. Its index server is easily overloaded, and its notes ask
 * readers to go easy on it, so this reader uses the same index from the files:
 * a summary with one line for every 3,000 captures, sorted by address, and
 * then only the few blocks that hold the pages of the record. Everything is
 * kept in `.cache/`, so that nothing is asked for twice.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { USER_AGENT } from './fetch.ts';
import { safeName } from './store.ts';
import type { WarcPlace } from './types.ts';

const FILES = 'https://data.commoncrawl.org';
const CRAWL_LIST = 'https://index.commoncrawl.org/collinfo.json';
/** Common Crawl calls one request a second polite. */
const SPACING_MS = 1_300;
const TIMEOUT_MS = 60_000;
/** Waits after an answer that the server is busy, which it gives to everybody at such times. */
const BUSY_WAITS_MS = [15_000, 60_000];

/** One copy of a page as the index lists it. */
export interface Capture extends WarcPlace {
  status: number;
  /** Set when the crawler kept only the beginning of the page. */
  truncated?: string;
}

/** Ends a collection: the time is up, or the server does not want to answer. */
export class Stopped extends Error {}

export interface ReaderOptions {
  spacingMs?: number;
  busyWaitsMs?: number[];
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** Reads one file, or a piece of one, at a time and at a fixed pace. */
export class SlowReader {
  /** Requests made so far. */
  requests = 0;
  private readonly deadline: number;
  private readonly spacingMs: number;
  private readonly busyWaitsMs: number[];
  private readonly fetch: typeof globalThis.fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private nextStart = 0;

  constructor(deadline: number, options: ReaderOptions = {}) {
    this.deadline = deadline;
    this.spacingMs = options.spacingMs ?? SPACING_MS;
    this.busyWaitsMs = options.busyWaitsMs ?? BUSY_WAITS_MS;
    this.fetch = options.fetch ?? globalThis.fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
  }

  /** The bytes from `offset`, at most `length` of them, or the whole file. */
  async get(url: string, offset?: number, length?: number): Promise<Buffer> {
    const part = offset !== undefined && length !== undefined;
    return (await this.ask(url, 'GET', part ? `bytes=${offset}-${offset + length - 1}` : undefined)).body;
  }

  /** The size of a file in bytes. */
  async size(url: string): Promise<number> {
    return (await this.ask(url, 'HEAD')).size;
  }

  private async ask(url: string, method: string, range?: string): Promise<{ body: Buffer; size: number }> {
    const headers = { 'user-agent': USER_AGENT, ...(range ? { range } : {}) };
    for (let attempt = 0; ; attempt++) {
      const now = this.now();
      if (now >= this.deadline) throw new Stopped('The time of this run is up.');
      const start = Math.max(now, this.nextStart);
      this.nextStart = start + this.spacingMs;
      if (start > now) await this.sleep(start - now);

      this.requests++;
      let problem: string;
      try {
        const response = await this.fetch(url, { method, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.status === (range ? 206 : 200)) {
          return { body: Buffer.from(await response.arrayBuffer()), size: Number(response.headers.get('content-length')) };
        }
        // A refusal is respected at once. Only 'busy' is worth another question.
        if (response.status < 500) {
          throw new Stopped(`Common Crawl answered HTTP ${response.status} for ${url}, so nothing more is asked of it.`);
        }
        problem = `HTTP ${response.status}`;
      } catch (error) {
        if (error instanceof Stopped) throw error;
        problem = error instanceof Error ? error.message : String(error);
      }
      const wait = this.busyWaitsMs[attempt];
      if (wait === undefined) throw new Stopped(`Common Crawl is too busy at present (${problem}).`);
      await this.sleep(wait);
    }
  }
}

/** The index sorts addresses by host, with the host turned round: '/pip' is listed as 'uk,gov)/pip'. */
const HOST_KEY = 'uk,gov)';

/** One line of the summary: the first address of a block, and where the block lies. */
interface IndexBlock {
  key: string;
  file: string;
  offset: number;
  length: number;
}

export function parseSummary(text: string): IndexBlock[] {
  return text.split('\n').flatMap((line) => {
    const [head, file, offset, length] = line.split('\t');
    if (!head || !file || !offset || !length) return [];
    return [{ key: head.split(' ')[0]!, file, offset: Number(offset), length: Number(length) }];
  });
}

/** Keeps the lines of an index block that show one of the paths. Addresses with a query are other pages. */
export function parseBlock(text: string, crawl: string, paths: Set<string>): Capture[] {
  return text.split('\n').flatMap((line): Capture[] => {
    const [key, timestamp] = line.split(' ', 2);
    if (!key?.startsWith(HOST_KEY) || !timestamp) return [];
    const path = key.slice(HOST_KEY.length).replace(/\/$/, '');
    if (!paths.has(path)) return [];
    const entry = JSON.parse(line.slice(line.indexOf('{'))) as Record<string, string>;
    return [
      {
        time: timestamp.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, '$1-$2-$3T$4:$5:$6Z'),
        path, crawl, file: entry.filename!, offset: Number(entry.offset), length: Number(entry.length), status: Number(entry.status),
        ...(entry.truncated ? { truncated: entry.truncated } : {}),
      },
    ];
  });
}

/** The page inside a record: it stands behind the headers of the archive and those of the server. */
export function pageOf(record: Buffer): string {
  const text = gunzipSync(record);
  const archiveHeaders = text.indexOf('\r\n\r\n');
  const serverHeaders = text.indexOf('\r\n\r\n', archiveHeaders + 4);
  if (archiveHeaders === -1 || serverHeaders === -1) throw new Error('not a record of a page');
  return text.subarray(serverHeaders + 4).toString('utf8');
}

/** Sizes in bytes of the pieces in which the summary is searched, and then read. */
const PROBE = 2_000;
const STRETCH = 60_000;

export class CommonCrawl {
  private readonly dir: string;
  private readonly reader: SlowReader;

  constructor(dir: string, reader = new SlowReader(0)) {
    this.dir = dir;
    this.reader = reader;
  }

  get requests(): number {
    return this.reader.requests;
  }

  private recordFile(capture: WarcPlace): string {
    return join(this.dir, 'records', safeName(capture.path), `${capture.time.replace(/[-:]/g, '')}.warc.gz`);
  }

  /** Names of the crawls that ran between two dates, oldest first. The index server is asked for them once. */
  async crawls(since: string, until: string): Promise<string[]> {
    const file = join(this.dir, 'crawls.json');
    if (!existsSync(file)) this.save(file, await this.reader.get(CRAWL_LIST));
    const list = JSON.parse(readFileSync(file, 'utf8')) as { id: string; from: string; to: string }[];
    return list.filter((crawl) => crawl.to >= since && crawl.from < until).map((crawl) => crawl.id).sort();
  }

  /** The lines of the summary that cover GOV.UK, found by halving the sorted file. */
  private async summary(url: string): Promise<IndexBlock[]> {
    let low = 0;
    let high = await this.reader.size(url);
    while (high - low > STRETCH) {
      const middle = Math.floor((low + high) / 2);
      const [, line] = (await this.reader.get(url, middle, PROBE)).toString('utf8').split('\n');
      if (!line) throw new Error('the summary of the index has an unexpected form');
      if (line < `${HOST_KEY}/`) low = middle;
      else high = middle;
    }
    let text = '';
    // One line past GOV.UK is wanted as well, because it shows where the last block ends.
    while (!text.split('\n').slice(1, -1).some((line) => line > `${HOST_KEY}0`)) {
      const piece = await this.reader.get(url, low + Buffer.byteLength(text), STRETCH);
      if (piece.length === 0) break;
      text += piece.toString('utf8');
    }
    return parseSummary(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n')));
  }

  /** Every listed copy in the crawls that were searched so far, oldest first. */
  knownCaptures(): Capture[] {
    const dir = join(this.dir, 'index');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .flatMap((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as Capture[])
      .sort((a, b) => a.time.localeCompare(b.time));
  }

  /** Looks up the paths in the index of one crawl, once. */
  async search(crawl: string, paths: Set<string>): Promise<void> {
    const file = join(this.dir, 'index', `${crawl}.json`);
    if (existsSync(file)) return;
    const keys = [...paths].map((path) => HOST_KEY + path);
    const base = `${FILES}/cc-index/collections/${crawl}/indexes`;
    const blocks = await this.summary(`${base}/cluster.idx`);
    const captures: Capture[] = [];
    for (const [position, block] of blocks.entries()) {
      const end = blocks[position + 1]?.key ?? '~';
      if (!keys.some((key) => key >= block.key && key <= end)) continue;
      const piece = await this.reader.get(`${base}/${block.file}`, block.offset, block.length);
      captures.push(...parseBlock(gunzipSync(piece).toString('utf8'), crawl, paths));
    }
    this.save(file, `${JSON.stringify(captures)}\n`);
  }

  cachedPage(capture: WarcPlace): string | null {
    const file = this.recordFile(capture);
    return existsSync(file) ? pageOf(readFileSync(file)) : null;
  }

  async page(capture: Capture): Promise<string> {
    const cached = this.cachedPage(capture);
    if (cached !== null) return cached;
    const record = await this.reader.get(`${FILES}/${capture.file}`, capture.offset, capture.length);
    this.save(this.recordFile(capture), record);
    return pageOf(record);
  }

  private save(file: string, content: string | Buffer): void {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}
