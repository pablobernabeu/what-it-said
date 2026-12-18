/**
 * Starts the record of chosen pages with copies from Common Crawl.
 *
 * `node src/backfill.ts` collects copies for up to 17 minutes and then builds
 * the record. Downloads stay in `.cache/`, so a second run continues where the
 * first stopped. `--offline` builds from the cache alone, which is enough after
 * a change to the extraction rules.
 *
 * Every version comes from a single copy. A guide has one address per part,
 * and only its first page describes the whole guide (see `page-html.ts`), so
 * copies of the other parts are not used: parts of different editions would
 * add up to a guide that never existed.
 */

import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { hashBlocks } from './blocks.ts';
import { CommonCrawl, SlowReader, Stopped } from './commoncrawl.ts';
import type { Capture } from './commoncrawl.ts';
import type { ExtractedPage } from './extract.ts';
import { extractWebPage } from './page-html.ts';
import { rebuildPage } from './rebuild.ts';
import { PROJECT_DIR, Store, closeVersion, readPages } from './store.ts';
import type { PageState, StoredVersion } from './store.ts';
import type { WarcPlace } from './types.ts';

const CACHE_DIR = join(PROJECT_DIR, '.cache', 'common-crawl');
const START = '2025-10-01T00:00:00Z';
const PAGE_LIMIT = 120;
/** Pages of other types have no rule for their web page, or the API does not hold all that the page shows. */
const READABLE_TYPES = ['guide', 'answer', 'detailed_guide'];

/** The text of a page with the copy that showed it. */
export interface Sighting {
  page: ExtractedPage;
  copy: Capture;
}

const placeOf = ({ time, path, crawl, file, offset, length }: Capture): WarcPlace => ({ time, path, crawl, file, offset, length });

/** Neighbouring sightings of the same text become one version that was confirmed several times. */
export function versionsFrom(path: string, sightings: Sighting[]): StoredVersion[] {
  const versions: StoredVersion[] = [];
  for (const { page, copy } of sightings) {
    const { title, documentType, publicUpdatedAt, latestChangeNote, sentOutAt, blocks } = page;
    const hash = hashBlocks(blocks);
    const last = versions.at(-1);
    if (last?.hash === hash) {
      const confirmed = closeVersion(last, copy.time, { publicUpdatedAt, latestChangeNote });
      versions[versions.length - 1] = { ...confirmed, warc: [last.warc![0]!, placeOf(copy)] };
      continue;
    }
    versions.push({
      path, title, documentType, source: 'common-crawl', seen: copy.time, lastConfirmed: copy.time, publicUpdatedAt, latestChangeNote,
      sentOutAt: sentOutAt ?? undefined, warc: [placeOf(copy)], hash, blocks,
    });
  }
  return versions;
}

/** 'What PIP is for' becomes 'what-pip-is-for', as in the addresses of GOV.UK. */
const slug = (title: string): string => title.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** The addresses under which a page can be read whole. The first part of a guide has an address of its own as well. */
export function wholeAddresses(version: StoredVersion): string[] {
  const path = version.path.toLowerCase();
  const firstPart = version.documentType === 'guide' ? version.blocks.find((block) => block.kind === 'part') : undefined;
  return firstPart ? [path, `${path}/${slug(firstPart.text)}`] : [path];
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

/**
 * The version with which the daily record of a page began. Copies are only
 * wanted from the days before it: a copy from the same day would take that
 * day's address and move the daily wording's address, which must never change.
 */
const firstDaily = (store: Store, state: PageState): StoredVersion | undefined =>
  store.readVersions(state.path).find((version) => version.source === 'govuk-content-api');

/** A page of the record with the copies that show it, oldest first. */
export interface Candidate {
  state: PageState;
  copies: Capture[];
}

export function candidates(store: Store, states: PageState[], captures: Capture[]): Candidate[] {
  const byPath = groupBy(captures, (capture) => capture.path);
  return states.flatMap((state) => {
    if (!READABLE_TYPES.includes(state.documentType)) return [];
    const daily = firstDaily(store, state);
    if (!daily) return [];
    const copies = wholeAddresses(daily)
      .flatMap((path) => byPath.get(path) ?? [])
      .filter((copy) => copy.status === 200 && !copy.truncated && copy.time >= START && copy.time.slice(0, 10) < daily.seen.slice(0, 10))
      .sort((a, b) => a.time.localeCompare(b.time));
    return copies.length > 0 ? [{ state, copies }] : [];
  });
}

const crawlCount = (candidate: Candidate): number => new Set(candidate.copies.map((copy) => copy.crawl)).size;

/** Pages marked in `config/pages.json` come first, then those with copies in the most crawls. */
export function choose(found: Candidate[], marked: Set<string>, limit = PAGE_LIMIT): Candidate[] {
  const rank = (candidate: Candidate): number => (marked.has(candidate.state.path) ? 1_000 : 0) + crawlCount(candidate);
  return [...found].sort((a, b) => rank(b) - rank(a)).slice(0, limit);
}

/** A stretch between two copies with the same text is worth another look inside only if it is longer than this. */
const CONFIRMED_DAYS = 40;
/** A stretch in which the wording changed matters more than one of the same length in which it did not. */
const CHANGE_WEIGHT = 4;

const daysBetween = (from: Capture, to: Capture): number => (Date.parse(to.time) - Date.parse(from.time)) / 86_400_000;

/**
 * Reads the copies in the order in which they teach most: the first and the
 * last of every page, and then always one from the middle of the longest
 * stretch, of whatever page, in which a change is known to lie or could hide.
 * A collection that is cut short has then closed the widest gaps.
 */
export class Collector {
  private readonly source: CommonCrawl;
  /** The hash of each wording that was read, or null for a copy that cannot be read. */
  private readonly hashes = new Map<Capture, string | null>();

  constructor(source: CommonCrawl) {
    this.source = source;
  }

  async run(chosen: Candidate[]): Promise<void> {
    for (const { copies } of chosen) {
      for (const copy of copies) if (this.source.cachedPage(copy) !== null) await this.read(copy);
    }
    for (const { copies } of chosen) {
      await this.read(copies[0]!);
      await this.read(copies.at(-1)!);
    }
    for (let next = this.next(chosen); next; next = this.next(chosen)) await this.read(next);
  }

  /** The copy nearest to the middle of the stretch that weighs most. */
  private next(chosen: Candidate[]): Capture | undefined {
    let best: { between: Capture[]; middle: number; weight: number } | undefined;
    for (const { copies } of chosen) {
      let from: Capture | undefined;
      let between: Capture[] = [];
      for (const copy of copies) {
        const hash = this.hashes.get(copy);
        if (hash === undefined) between.push(copy);
        if (!hash) continue;
        const days = from ? daysBetween(from, copy) : 0;
        const differs = from !== undefined && this.hashes.get(from) !== hash;
        const weight = days * (differs ? CHANGE_WEIGHT : 1);
        if (from && between.length > 0 && (differs || days > CONFIRMED_DAYS) && weight > (best?.weight ?? -1)) {
          best = { between, middle: (Date.parse(from.time) + Date.parse(copy.time)) / 2, weight };
        }
        from = copy;
        between = [];
      }
    }
    const distance = (copy: Capture): number => Math.abs(Date.parse(copy.time) - best!.middle);
    return best?.between.reduce((nearest, copy) => (distance(copy) < distance(nearest) ? copy : nearest));
  }

  private async read(copy: Capture): Promise<void> {
    if (this.hashes.has(copy)) return;
    const html = await this.source.page(copy);
    let hash: string | null = null;
    try {
      hash = hashBlocks(extractWebPage(html).blocks);
    } catch {
      // The build names the copies that could not be read.
    }
    this.hashes.set(copy, hash);
  }
}

/** What the cache holds of a page, as sightings in order of time. */
function cachedSightings(source: CommonCrawl, copies: Capture[]): Sighting[] {
  return copies.flatMap((copy) => {
    const html = source.cachedPage(copy);
    if (html === null) return [];
    try {
      return [{ page: extractWebPage(html), copy }];
    } catch (error) {
      console.log(`skipped ${copy.path} of ${copy.time}: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  });
}

/**
 * Replaces the versions from Common Crawl by those in the cache and derives
 * the changes anew. A page keeps its versions when the cache lacks a copy
 * behind one of them, as it does on another computer.
 */
export function build(source: CommonCrawl, store: Store, found: Candidate[]): void {
  const index = store.readIndex();
  if (!index) return;
  const copiesOf = new Map(found.map(({ state, copies }) => [state.path, copies]));
  const total = { pages: 0, copies: 0, versions: 0, changes: 0 };
  index.pages = index.pages.map((state) => {
    const copies = copiesOf.get(state.path);
    if (!copies) return state;
    const stored = store.readVersions(state.path).filter((version) => version.source === 'common-crawl');
    if (stored.some((version) => version.warc?.some((place) => source.cachedPage(place) === null))) {
      console.log(`kept ${state.path} as it was: some of its copies are not in the cache`);
      return state;
    }
    const sightings = cachedSightings(source, copies);
    if (sightings.length === 0 && stored.length === 0) return state;
    const versions = versionsFrom(state.path, sightings);
    for (const version of stored) store.removeVersion(version);
    for (const version of versions) store.writeVersion(version);
    const next = rebuildPage(store, state, index);
    total.pages++;
    total.copies += sightings.length;
    total.versions += versions.length;
    total.changes += next.changes;
    return next;
  });
  store.writeIndex(index);
  console.log(`${total.copies} copies of ${total.pages} pages gave ${total.versions} versions, and these pages have ${total.changes} changes.`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { offline: { type: 'boolean', default: false }, minutes: { type: 'string', default: '17' } },
  });
  const store = new Store();
  const index = store.readIndex();
  if (!index) throw new Error('Run the capture first: the back-fill needs a present text to lead up to.');
  const source = new CommonCrawl(CACHE_DIR, new SlowReader(values.offline ? 0 : Date.now() + Number(values.minutes) * 60_000));

  if (!values.offline) {
    try {
      const daily = index.pages.flatMap((state) => firstDaily(store, state) ?? []);
      const until = daily.map((version) => version.seen).sort().at(-1) ?? START;
      const paths = new Set(daily.flatMap(wholeAddresses));
      for (const crawl of await source.crawls(START, until)) await source.search(crawl, paths);
      const marked = new Set(readPages().pages.filter((page) => page.backfill).map((page) => page.path));
      await new Collector(source).run(choose(candidates(store, index.pages, source.knownCaptures()), marked));
      console.log(`Nothing more to collect. ${source.requests} requests in this run.`);
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
      console.log(`${error.message} ${source.requests} requests in this run. Another run continues from here.`);
    }
  }
  build(source, store, candidates(store, index.pages, source.knownCaptures()));
}

if (import.meta.main) await main();
