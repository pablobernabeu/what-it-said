/**
 * The daily run: reads every page, compares it with the record and stores what
 * changed. `node src/capture.ts [--summary <file>]`.
 *
 * Exit code 0: the run was complete enough. 2: more than 5% of the pages could
 * not be read; what was read is stored. 1: the run broke off.
 *
 * The run log and the summary are written last. Where they exist, the record
 * is whole and can be committed.
 */

import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { hashBlocks } from './blocks.ts';
import { EXTRACTOR_VERSION, extractPage, utc } from './extract.ts';
import type { ExtractedPage } from './extract.ts';
import { PoliteClient, fetchPage } from './fetch.ts';
import type { ContentItem, PageResult } from './fetch.ts';
import { acrossRuleChange, countChanges, wordingChange } from './history.ts';
import { plainText } from './html.ts';
import { rebuildPage } from './rebuild.ts';
import { Store, closeVersion, keepNotes, readPages, timestamp } from './store.ts';
import type { PageState, PageStatus, RecordIndex, StoredChange, StoredVersion } from './store.ts';
import type { PageConfig, RunLog } from './types.ts';

/** Share of unread pages above which a run counts as failed. */
export const FAILURE_LIMIT = 0.05;

/**
 * How long a run may read. The job on GitHub is stopped at a fixed time, and
 * by then everything that was read must have been stored and pushed.
 */
const BUDGET_MS = 20 * 60_000;

/**
 * After so many failures the source is unwell. Waiting for it at every further
 * page would use up the time of the pages that can still be read, and all of
 * them get a second look at the end.
 */
const PATIENCE = 5;

/** Waits before the later looks at pages that could not be read. Most faults at the source pass within minutes. */
const PAUSES_MS = [0, 2 * 60_000, 5 * 60_000];

/** A page that has been unreadable for so many days is named in the report, also when the run was good. */
const FAILING_DAYS = 3;

/**
 * Editors change a few pages a day. Where more than this share changes at once,
 * or where the same passage changes on more than `SAME_PASSAGE_PAGES` pages, a
 * new template or a fault at the source is as likely, and feeds cannot be
 * recalled. Such changes are held back until a person has looked at them.
 */
const MASS_CHANGE = 0.1;
const SAME_PASSAGE_PAGES = 10;

/** A page that loses more than this share of its text may have been answered in part. */
const GREAT_LOSS = 0.6;
/** Shorter pages lose such a share in an ordinary edit. */
const CHARACTERS_FOR_A_GREAT_LOSS = 1_000;

export interface CaptureSummary {
  date: string;
  ok: boolean;
  /** One line for the log and the commit. */
  message: string;
  /** Everything that a person should look at, as Markdown for an issue. Empty when there is nothing. */
  report: string;
  pages: number;
  checked: number;
  changed: string[];
  /** Pages that were withdrawn, redirected, removed or restored. */
  events: { path: string; kind: StoredChange['kind'] }[];
  /** Pages whose changes wait for a decision. */
  held: string[];
  /** Wording changes for which GOV.UK moved neither its date nor its history. */
  publicDateUnmoved: number;
  failed: RunLog['failed'];
  failedShare: number;
}

interface CaptureOptions {
  pages: PageConfig[];
  store: Store;
  /** With `retry` the reader may wait and ask again. Without it, one attempt has to do. */
  read: (path: string, retry: boolean) => Promise<PageResult>;
  budgetMs?: number;
  now?: () => number;
  pause?: (ms: number) => Promise<unknown>;
  log?: (line: string) => void;
}

interface Reading {
  page: PageConfig;
  result: PageResult;
  at: string;
}

/** Looks at missing and unreadable pages again at the end, when a passing fault may be over. */
async function readAll(options: CaptureOptions, now: () => number): Promise<Reading[]> {
  const deadline = now() + (options.budgetMs ?? BUDGET_MS);
  const readings: Reading[] = [];
  let failures = 0;
  for (const page of options.pages) {
    const result: PageResult =
      now() < deadline ? await options.read(page.path, failures < PATIENCE) : { status: 'failed', reason: 'not read, because the time of the run was up' };
    if (result.status === 'failed') failures++;
    readings.push({ page, result, at: timestamp(now()) });
  }
  for (const wait of PAUSES_MS) {
    const failed = readings.filter(({ result }) => result.status === 'failed');
    const again = wait === 0 ? readings.filter(({ result }) => result.status === 'failed' || result.status === 'removed') : failed;
    if (again.length === 0 || now() + wait >= deadline) break;
    if (wait > 0) await (options.pause ?? sleep)(wait);
    for (const reading of again) {
      if (now() >= deadline) break;
      reading.result = await options.read(reading.page.path, false);
      reading.at = timestamp(now());
    }
  }

  // Pages vanish one at a time. Many at once point to a fault at the source.
  const removed = readings.filter((reading) => reading.result.status === 'removed');
  if (removed.length > Math.max(3, readings.length * FAILURE_LIMIT)) {
    for (const reading of removed) {
      reading.result = { status: 'failed', reason: `not found, together with ${removed.length - 1} other pages` };
    }
  }
  return readings;
}

/** GOV.UK puts this mark before the title of some withdrawn publications. */
const withoutMark = (item: ContentItem): ContentItem => ({ ...item, title: item.title.replace(/^\[Withdrawn\]\s*/i, '') });

/** Everything that one reading adds to the record of a page. */
interface Outcome {
  state: PageState;
  changes: StoredChange[];
  /** Share of the text that is gone, where it is great enough to be doubted. */
  lost?: number;
}

function eventFor(state: PageState, status: PageStatus, at: string, result: PageResult): StoredChange {
  const explanation = result.status === 'withdrawn' ? plainText(result.item.withdrawn_notice?.explanation ?? '') : '';
  const kind = status === 'live' ? 'restored' : status;
  return {
    // A page can also change its wording on the day of the event.
    id: `${state.path}@${at}-${kind}`,
    path: state.path,
    title: state.title,
    topic: state.topic,
    kind,
    source: 'govuk-content-api',
    after: state.lastChecked ?? state.lastConfirmed,
    before: at,
    publicDateMoved: 'unknown',
    publicDateBefore: state.publicUpdatedAt,
    publicDateAfter: result.status === 'withdrawn' ? utc(result.item.public_updated_at) : null,
    ...(explanation ? { changeNote: explanation } : {}),
    labels: [],
    important: false,
    blocks: [],
    fromHash: state.hash,
    toHash: status === 'live' || status === 'withdrawn' ? state.hash : '',
    ...(result.status === 'redirected' ? { redirectedTo: result.to } : {}),
  };
}

function firstState(page: PageConfig, version: StoredVersion, status: PageStatus): PageState {
  return {
    path: page.path, topic: page.topic, title: version.title, documentType: version.documentType, status,
    firstSeen: version.seen, seen: version.seen, lastConfirmed: version.lastConfirmed, hash: version.hash,
    publicUpdatedAt: version.publicUpdatedAt, latestChangeNote: version.latestChangeNote,
    versions: 1, changes: 0, lastChange: null,
  };
}

function toVersion(path: string, page: ExtractedPage, at: string): StoredVersion {
  return {
    path, title: page.title, documentType: page.documentType, source: 'govuk-content-api', seen: at, lastConfirmed: at,
    publicUpdatedAt: page.publicUpdatedAt, latestChangeNote: page.latestChangeNote, sentOutAt: page.sentOutAt ?? undefined,
    hash: hashBlocks(page.blocks), blocks: page.blocks,
  };
}

/**
 * A run that broke off may have stored more than it entered in the index. What
 * the files hold is taken over, so that the next run stores nothing twice.
 */
function caughtUp(store: Store, state: PageState, index: RecordIndex): PageState {
  const newest = store.newestVersion(state.path);
  const event = store.readChanges(state.path).find((change) => change.kind !== 'wording');
  let next = state;
  if (newest && newest.seen > state.seen) {
    const { title, documentType, seen, lastConfirmed, hash, publicUpdatedAt, latestChangeNote } = newest;
    next = { ...next, title, documentType, seen, lastConfirmed, hash, publicUpdatedAt, latestChangeNote };
  }
  if (event && event.before > (state.lastChecked ?? state.lastConfirmed)) {
    const status = event.kind === 'restored' ? 'live' : (event.kind as PageStatus);
    next = { ...next, status, lastChecked: event.before, ...(event.redirectedTo ? { redirectedTo: event.redirectedTo } : {}) };
  }
  return next === state ? state : rebuildPage(store, next, index);
}

const textLength = (version: StoredVersion): number => version.blocks.reduce((sum, block) => sum + block.text.length, 0);

/** The share of its text that a page lost, if that is great enough to be doubted. */
function greatLoss(before: StoredVersion, after: StoredVersion): number | undefined {
  const length = textLength(before);
  const lost = 1 - textLength(after) / length;
  return length >= CHARACTERS_FOR_A_GREAT_LOSS && lost > GREAT_LOSS ? lost : undefined;
}

/** Applies the text that was read to the record of a page. */
function recordText(store: Store, page: PageConfig, state: PageState, version: StoredVersion, rulesChanged: string[]): Outcome {
  const confirmed: PageState = {
    ...state,
    topic: page.topic, title: version.title, documentType: version.documentType, lastConfirmed: version.seen,
    publicUpdatedAt: version.publicUpdatedAt, latestChangeNote: version.latestChangeNote,
  };
  if (version.hash === state.hash) {
    if (state.publicUpdatedAt !== version.publicUpdatedAt || state.latestChangeNote?.date !== version.latestChangeNote?.date) {
      confirmed.dateMovedAlone = { seen: version.seen, from: state.publicUpdatedAt, to: version.publicUpdatedAt };
    }
    // Versions stored before the moment of sending was kept can learn it later, as long as it is no younger than they are.
    if (version.sentOutAt && version.sentOutAt <= state.seen) {
      const stored = store.readVersion(state.path, state.seen);
      if (!stored.sentOutAt) store.writeVersion({ ...stored, sentOutAt: version.sentOutAt });
    }
    return { state: confirmed, changes: [] };
  }

  const previous = closeVersion(store.readVersion(state.path, state.seen), state.lastConfirmed, {
    publicUpdatedAt: state.publicUpdatedAt,
    latestChangeNote: state.latestChangeNote,
  });
  const earlier = store.readVersions(state.path).filter((old) => old.seen < previous.seen);
  const change = acrossRuleChange(previous, version, rulesChanged) ? null : wordingChange(previous, version, page.topic, earlier);
  store.writeVersion(previous);
  store.writeVersion(version);
  return {
    state: { ...confirmed, seen: version.seen, hash: version.hash, versions: state.versions + 1 },
    changes: change ? [change] : [],
    lost: greatLoss(previous, version),
  };
}

/** Stores what one reading brought, apart from its changes. */
function record(store: Store, reading: Reading, known: PageState | undefined, rulesChanged: string[]): Outcome | { reason: string } {
  const { page, result, at } = reading;
  if (result.status === 'failed') return { reason: result.reason };

  let state = known;
  const changes: StoredChange[] = [];
  const status: PageStatus = result.status === 'ok' ? 'live' : result.status;
  if (state && state.status !== status) {
    changes.push(eventFor(state, status, at, result));
    const { redirectedTo: _redirectedTo, lastChecked: _lastChecked, ...rest } = state;
    state = { ...rest, status };
  }
  if (result.status === 'redirected' || result.status === 'removed') {
    if (!state) return { reason: result.status === 'removed' ? 'not found' : `leads to ${result.to}` };
    if (result.status === 'redirected') state = { ...state, redirectedTo: result.to };
    return { state: { ...state, lastChecked: at }, changes };
  }

  let extracted: ExtractedPage;
  try {
    extracted = extractPage(withoutMark(result.item));
  } catch (error) {
    return { reason: error instanceof Error ? error.message : String(error) };
  }
  // The whole history, because a later reading can hold the note of an edit that an earlier interval covered.
  if (extracted.changeHistory) store.writeNotes(page.path, keepNotes(store.readNotes(page.path), extracted.changeHistory, at));
  const version = toVersion(page.path, extracted, at);
  if (!state) {
    store.writeVersion(version);
    return { state: firstState(page, version, status), changes };
  }
  const outcome = recordText(store, page, state, version, rulesChanged);
  return { ...outcome, changes: [...changes, ...outcome.changes] };
}

/** What became of one page in this run. */
interface Entry {
  path: string;
  outcome?: Outcome;
  failure?: { at: string; reason: string };
}

/**
 * Whether so many pages changed at once that a person should look before
 * anything is published. In a short list of pages a tenth is a handful, and a
 * handful of changes on one day is ordinary.
 */
function isMassChange(changes: StoredChange[], pages: number): boolean {
  if (changes.length > Math.max(SAME_PASSAGE_PAGES, MASS_CHANGE * pages)) return true;
  const pagesOf = new Map<string, number>();
  for (const { blocks } of changes) {
    const passages = new Set(blocks.filter((block) => block.op !== 'moved').map((block) => JSON.stringify([block.op, block.before?.text, block.after?.text])));
    for (const passage of passages) pagesOf.set(passage, (pagesOf.get(passage) ?? 0) + 1);
  }
  return [...pagesOf.values()].some((count) => count > SAME_PASSAGE_PAGES);
}

/**
 * Adds a run to the log of its day. What an earlier run of the day read stays
 * read, even if a later one failed.
 */
function mergeRuns(earlier: RunLog | null, run: RunLog, states: Map<string, PageState>, pages: number): RunLog {
  if (!earlier) return run;
  const readToday = (path: string): boolean => {
    const state = states.get(path);
    return state !== undefined && (state.lastChecked ?? state.lastConfirmed) >= earlier.started;
  };
  const join = (a: string[] = [], b: string[] = []): string[] => [...new Set([...a, ...b])];
  const listed = (paths: string[]): string[] | undefined => (paths.length > 0 ? paths : undefined);
  const single = ({ started, finished, checked, failed }: RunLog): NonNullable<RunLog['runs']>[number] => ({ started, finished, checked, failed: failed.length });
  const failed = run.failed.filter(({ path }) => !readToday(path));
  return {
    ...run,
    started: earlier.started,
    checked: pages - failed.length,
    changed: join(earlier.changed, run.changed),
    held: listed(join(earlier.held, run.held)),
    discarded: listed(join(earlier.discarded)),
    failed,
    runs: [...(earlier.runs ?? [single(earlier)]), single(run)],
  };
}

const REPORTED_PAGES = 30;

function listOf(lines: string[]): string[] {
  const rest = lines.length - REPORTED_PAGES;
  return [...lines.slice(0, REPORTED_PAGES).map((line) => `- ${line}`), ...(rest > 0 ? [`- and ${rest} more`] : [])];
}

const day = (moment: string): string => moment.slice(0, 10);

/**
 * Everything that waits for a person: what this run met, and what earlier runs
 * left open. Lines about the same matter read the same every day, so that the
 * issue is only touched when there is news.
 */
function describe(store: Store, summary: Omit<CaptureSummary, 'report'>, entries: Entry[], states: Map<string, PageState>, pages: PageConfig[]): string {
  const sections: string[][] = [];
  const section = (title: string, lines: string[]): void => {
    if (lines.length > 0) sections.push([title, '', ...listOf(lines)]);
  };
  if (!summary.ok) section(`${summary.message}.`, summary.failed.map(({ path, reason }) => `\`${path}\`: ${reason}`));

  const recorded = new Set(pages.map((page) => page.path));
  const listed = pages.flatMap((page) => states.get(page.path) ?? []);
  section(
    'Pages that now lead to an address outside the record. To follow one, put the new address into `config/pages.json` in place of the old one.',
    listed
      .filter((state) => state.status === 'redirected' && !recorded.has((state.redirectedTo ?? '').replace(/[#?].*$/, '')))
      .map((state) => `\`${state.path}\` leads to \`${state.redirectedTo || 'an unknown address'}\`. New entry: \`{"path": "${(state.redirectedTo ?? '').replace(/[#?].*$/, '')}", "topic": "${state.topic}"}\``),
  );
  section(
    `Found on ${summary.date}:`,
    summary.events.map(({ path, kind }) => `\`${path}\` was ${kind}`),
  );
  section(
    `Pages that lost more than ${GREAT_LOSS * 100}% of their text on ${summary.date}. The answer of GOV.UK may have been incomplete.`,
    entries.flatMap(({ path, outcome }) => (outcome?.lost ? [`\`${path}\` lost ${Math.round(outcome.lost * 100)}%`] : [])),
  );

  if (summary.ok) {
    const since = ({ failing }: PageState): string => day(failing!.since);
    section(
      `Pages that could not be read for ${FAILING_DAYS} days or longer:`,
      listed
        .filter((state) => state.failing && Date.parse(summary.date) - Date.parse(since(state)) >= FAILING_DAYS * 86_400_000)
        .map((state) => `\`${state.path}\` since ${since(state)}: ${state.failing!.reason}`),
    );
  }

  const waiting = new Map<string, string[]>();
  for (const state of states.values()) {
    if (!state.held) continue;
    for (const change of store.readChanges(state.path)) {
      if (change.held) waiting.set(day(change.before), [...(waiting.get(day(change.before)) ?? []), state.path]);
    }
  }
  for (const [date, paths] of [...waiting].sort()) {
    section(
      `Changes of ${date} on ${paths.length} pages are held back, because too many came at once. ` +
        `If GOV.UK edited these pages, run \`npm run release-held -- ${date}\`. If a template or a fault changed them, run \`npm run discard-held -- ${date}\`. Then commit \`data/\`.`,
      paths.map((path) => `\`${path}\``),
    );
  }
  return sections.map((lines) => lines.join('\n')).join('\n\n');
}

export async function capture(options: CaptureOptions): Promise<CaptureSummary> {
  const { store, pages } = options;
  const now = options.now ?? Date.now;
  const log = options.log ?? (() => {});
  const started = timestamp(now());
  const date = day(started);

  const index: RecordIndex = store.readIndex() ?? { updated: started, extractor: EXTRACTOR_VERSION, rulesChanged: [], pages: [] };
  const rulesChanged = index.extractor === EXTRACTOR_VERSION ? index.rulesChanged : [...index.rulesChanged, started];
  const known = new Map(index.pages.map((state) => [state.path, caughtUp(store, state, index)]));

  const entries = (await readAll(options, now)).map((reading): Entry => {
    const { path } = reading.page;
    let outcome: ReturnType<typeof record>;
    try {
      outcome = record(store, reading, known.get(path), rulesChanged);
    } catch (error) {
      // One page that the rules cannot deal with must not cost the record of all others.
      outcome = { reason: error instanceof Error ? error.message : String(error) };
    }
    return 'reason' in outcome ? { path, failure: { at: reading.at, reason: outcome.reason } } : { path, outcome };
  });

  const changes = entries.flatMap(({ outcome }) => outcome?.changes ?? []);
  const wording = changes.filter((change) => change.kind === 'wording');
  if (isMassChange(wording, pages.length)) for (const change of wording) change.held = true;

  for (const { path, outcome, failure } of entries) {
    const state = known.get(path);
    if (failure) {
      log(`failed   ${path}: ${failure.reason}`);
      if (state) known.set(path, { ...state, failing: state.failing ?? { since: failure.at, reason: failure.reason } });
      continue;
    }
    const { failing: _failing, ...next } = outcome!.state;
    if (outcome!.changes.length === 0) {
      known.set(path, next);
      continue;
    }
    const all = [...outcome!.changes, ...store.readChanges(path)];
    store.writeChanges(path, all);
    known.set(path, { ...next, ...countChanges(all) });
    for (const change of outcome!.changes) log(`${change.held ? 'held' : change.kind.padEnd(8)} ${path}: ${change.blocks.length} passages`);
  }

  const order = new Map(pages.map((page, position) => [page.path, position]));
  const place = (state: PageState): number => order.get(state.path) ?? pages.length;
  const finished = timestamp(now());
  store.writeIndex({
    updated: finished,
    extractor: EXTRACTOR_VERSION,
    rulesChanged,
    discarded: index.discarded,
    pages: [...known.values()].sort((a, b) => place(a) - place(b) || a.path.localeCompare(b.path)),
  });

  const failed = entries.flatMap(({ path, failure }) => (failure ? [{ path, reason: failure.reason }] : []));
  const changed = [...new Set(changes.filter((change) => !change.held).map((change) => change.path))];
  const held = wording.filter((change) => change.held).map((change) => change.path);
  const checked = pages.length - failed.length;
  const run: RunLog = { date, started, finished, checked, changed, ...(held.length > 0 ? { held } : {}), failed };
  store.writeRun(mergeRuns(store.readRun(date), run, known, pages.length));

  const failedShare = pages.length === 0 ? 1 : failed.length / pages.length;
  const ok = failedShare <= FAILURE_LIMIT;
  const message = ok
    ? `${checked} of ${pages.length} pages read on ${date}, ${changed.length} changed${held.length > 0 ? `, ${held.length} held back` : ''}`
    : `${failed.length} of ${pages.length} pages could not be read on ${date}`;
  const summary: Omit<CaptureSummary, 'report'> = {
    date,
    ok,
    message,
    pages: pages.length,
    checked,
    changed,
    events: changes.filter((change) => change.kind !== 'wording').map(({ path, kind }) => ({ path, kind })),
    held,
    publicDateUnmoved: wording.filter((change) => change.publicDateMoved === 'no').length,
    failed,
    failedShare,
  };
  return { ...summary, report: describe(store, summary, entries, known, pages) };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { summary: { type: 'string' } } });
  const client = new PoliteClient({ timeoutMs: 10_000, retryDelaysMs: [2_000, 8_000] });
  const summary = await capture({
    pages: readPages().pages,
    store: new Store(),
    read: (path, retry) => fetchPage(path, client, retry),
    log: (line) => console.log(line),
  });
  if (values.summary) writeFileSync(values.summary, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(summary.message);
  if (summary.report) console.log(`\n${summary.report}`);
  if (!summary.ok) process.exitCode = 2;
}

if (import.meta.main) await main();
