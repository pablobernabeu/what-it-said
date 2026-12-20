/** Everything the pages of the site are built from, read once from `data/`. */

import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FAILURE_LIMIT } from '../capture.ts';
import { readPages, Store } from '../store.ts';
import type { PageState, StoredChange, StoredVersion } from '../store.ts';
import type { ChangeNote, KeptNote, RunLog, Topic, TopicId } from '../types.ts';
import { addDays, day, daysBetween, weekStart } from './dates.ts';
import { pageAddress, versionAddresses } from './paths.ts';
import { accountOf } from './summary.ts';
import type { Account } from './summary.ts';

export interface VersionEntry {
  version: StoredVersion;
  address: string;
  /**
   * The text is that of the version before. Copies from an archive and the daily
   * checks are stored apart, so one wording can have a version from each.
   */
  repeats: boolean;
  /** Found by a run that changed too many pages at once: 'held' until a person has looked, and 'discarded' when no edit of GOV.UK was behind it. */
  doubt?: 'held' | 'discarded' | undefined;
}

/** One wording with all neighbouring versions that hold it, and how long it is known to have stood. */
export interface Wording {
  versions: VersionEntry[];
  seen: string;
  lastConfirmed: string;
}

export interface PageEntry {
  state: PageState;
  /** The title, with the name of the manual for a section that does not give it. */
  title: string;
  topic: Topic;
  address: string;
  /** Oldest first. */
  versions: VersionEntry[];
  /** Newest first. */
  changes: ChangeEntry[];
  /** Days within the daily checks on which this page was not read. */
  missed: string[];
  /** GOV.UK's change history as far as the record kept it whole. Empty before it did. */
  kept: KeptNote[];
}

export interface ChangeEntry {
  change: StoredChange;
  page: PageEntry;
  /** Shown without the switch for minor edits. */
  shown: boolean;
  /** The moment is known only as lying between two dates more than a day apart. */
  interval: boolean;
  from?: VersionEntry;
  to?: VersionEntry;
  /** The leading passages, for lists and feeds. */
  account: Account;
  /** An earlier wording that this change brought back. */
  returned?: VersionEntry | undefined;
  /** Changes back and forth between the same two wordings in a fortnight, this one included. */
  swings: number;
  /** A later change between the same two wordings stands for this one in every list. */
  superseded: boolean;
  /**
   * Notes of GOV.UK's change history that the record holds and that are dated
   * between the two readings, oldest first. Over a long interval a note may
   * belong to an edit other than this one.
   */
  notes: NoteOnRecord[];
}

/** A note of GOV.UK's change history, and when the history was first read without it, if it was. */
export type NoteOnRecord = ChangeNote & Pick<KeptNote, 'goneBy'>;

export interface Week {
  monday: string;
  sunday: string;
  /** Days of the week on which the record should have been checked, up to the last run. */
  days: { day: string; run: RunLog | undefined }[];
  changes: ChangeEntry[];
}

/** Changes that a run found on so many pages at once that a person has to look at them first. */
export interface HeldRun {
  day: string;
  pages: number;
}

export interface SiteRecord {
  topics: Topic[];
  pages: PageEntry[];
  /** Newest first. Changes that are held back are nowhere in the record of the site. */
  changes: ChangeEntry[];
  /** Found by the daily checks, newest first. */
  daily: ChangeEntry[];
  /** Found by comparing archived copies. The one that can have been made last comes first. */
  archived: ChangeEntry[];
  held: HeldRun[];
  runs: RunLog[];
  /** The newest run that read enough of the pages. */
  lastCheck: RunLog;
  /** Newest first, from the first daily run on. */
  weeks: Week[];
}

/** A run counts as successful under the same limit that the capture uses. */
const succeeded = (run: RunLog): boolean => run.failed.length <= FAILURE_LIMIT * (run.checked + run.failed.length);

/**
 * Days of separation after which a change is dated as an interval. Two daily
 * checks are one day apart.
 */
const DAILY = 1;

/** Within this many days, a page that goes back and forth between two wordings is one piece of news. */
const FORTNIGHT = 14;

/** The same words on so many pages are a notice about a service. */
const WIDESPREAD = 3;

function readRuns(store: Store): RunLog[] {
  return readdirSync(join(store.dir, 'runs'))
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
    .sort()
    .flatMap((name) => store.readRun(name.slice(0, 10)) ?? []);
}

export const isArchived = (change: Pick<StoredChange, 'source'>): boolean => change.source !== 'govuk-content-api';

/** Newest first. On the same day the change whose moment is known best comes first. */
function byDate(a: ChangeEntry, b: ChangeEntry): number {
  return (
    day(b.change.before).localeCompare(day(a.change.before)) ||
    day(b.change.after).localeCompare(day(a.change.after)) ||
    a.change.title.localeCompare(b.change.title) ||
    b.change.before.localeCompare(a.change.before)
  );
}

/**
 * By the earliest day on which the change can have been made, the latest first.
 * By the day on which it was found, a change of last year would pass for news.
 */
function byEarliest(a: ChangeEntry, b: ChangeEntry): number {
  return (
    day(b.change.after).localeCompare(day(a.change.after)) ||
    day(a.change.before).localeCompare(day(b.change.before)) ||
    a.change.title.localeCompare(b.change.title)
  );
}

/** Oldest first. */
export function wordingsOf({ versions }: Pick<PageEntry, 'versions'>): Wording[] {
  const wordings: Wording[] = [];
  for (const entry of versions) {
    const { seen, lastConfirmed } = entry.version;
    const last = wordings.at(-1);
    if (last && entry.repeats) {
      last.versions.push(entry);
      if (lastConfirmed > last.lastConfirmed) last.lastConfirmed = lastConfirmed;
    } else wordings.push({ versions: [entry], seen, lastConfirmed });
  }
  return wordings;
}

/** 'Overview' says nothing on a list. The address holds the name of the manual: 'Calculating the minimum wage: Overview'. */
export function fullTitle({ title, path, documentType }: Pick<PageState, 'title' | 'path' | 'documentType'>): string {
  if (documentType !== 'manual_section') return title;
  const manual = path.split('/').at(-2)!.replaceAll('-', ' ');
  if (title.toLowerCase().startsWith(manual)) return title;
  return `${manual.charAt(0).toUpperCase()}${manual.slice(1)}: ${title}`;
}

/**
 * Links each change to the wording that it brought back, which the record
 * names in `Change.returned`, and finds changes back and forth between the same
 * two wordings. `changes` runs from the newest to the oldest.
 */
function linkReturns(changes: ChangeEntry[], versions: VersionEntry[]): void {
  const oldestFirst = changes.filter(({ change }) => change.kind === 'wording').reverse();
  oldestFirst.forEach((entry, index) => {
    const { change } = entry;
    entry.returned = versions.find(({ version }) => version.seen === change.returned);
    const previous = oldestFirst[index - 1];
    const isSwing = previous?.change.fromHash === change.toHash && previous.change.toHash === change.fromHash;
    if (!isSwing || daysBetween(previous.change.before, change.before) > FORTNIGHT) return;
    previous.superseded = true;
    entry.swings = previous.swings + 1;
  });
}

/**
 * Every note of GOV.UK's change history that the record holds for a page: the
 * whole history since the record kept it, and before that the newest note that
 * each reading stored. A daily reading of a guide can thus hold the note of an
 * edit that falls between two archived copies, whose web pages show no notes.
 */
export function notesOf(kept: KeptNote[], versions: StoredVersion[], state: Pick<PageState, 'latestChangeNote'>): NoteOnRecord[] {
  const newest = [...versions.flatMap((version) => [version.latestChangeNote, version.closing?.latestChangeNote]), state.latestChangeNote];
  const notes = new Map<string, NoteOnRecord>();
  for (const { date, note, goneBy } of kept) notes.set(JSON.stringify([date, note]), goneBy ? { date, note, goneBy } : { date, note });
  for (const entry of newest) {
    if (!entry) continue;
    const key = JSON.stringify([entry.date, entry.note]);
    if (!notes.has(key)) notes.set(key, { date: entry.date, note: entry.note });
  }
  return [...notes.values()];
}

/** How far ahead of a reading GOV.UK may date the note that the reading already holds. */
const NOTE_AHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * The notes dated after the earlier wording was last seen and no later than the
 * new one was first seen, oldest first. The note that the change itself names
 * counts as well if GOV.UK dated it up to a day ahead of the reading. The limit
 * matters because publishers reuse the words of a note: without it, a later note
 * with the same words would stand beside an earlier change.
 */
export function notesBetween(notes: NoteOnRecord[], { after, before, changeNote }: Pick<StoredChange, 'after' | 'before' | 'changeNote'>): NoteOnRecord[] {
  const aheadLimit = Date.parse(before) + NOTE_AHEAD_MS;
  return notes
    .filter(({ date, note }) => date > after && (date <= before || (note === changeNote && Date.parse(date) <= aheadLimit)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.note.localeCompare(b.note));
}

/** Days between the first and the last daily reading of a page that brought no text. */
function missedDays(versions: VersionEntry[], runs: Map<string, RunLog>, path: string): string[] {
  const daily = versions.map(({ version }) => version).filter((version) => !isArchived(version));
  if (daily.length === 0) return [];
  const missed: string[] = [];
  for (let date = addDays(day(daily[0]!.seen), 1); date < day(daily.at(-1)!.lastConfirmed); date = addDays(date, 1)) {
    const run = runs.get(date);
    if (!run || run.failed.some((failure) => failure.path === path)) missed.push(date);
  }
  return missed;
}

function toPage(store: Store, state: PageState, topic: Topic, runs: Map<string, RunLog>, discarded: Set<string>): { page: PageEntry; held: StoredChange[] } {
  const stored = store.readVersions(state.path);
  // While a wording stands, only the index is told that it was seen again.
  const versions = stored.map((version) => (version.seen === state.seen && state.lastConfirmed > version.lastConfirmed ? { ...version, lastConfirmed: state.lastConfirmed } : version));
  const addresses = versionAddresses(state.path, versions.map((version) => version.seen));
  const changes = store.readChanges(state.path);
  const held = changes.filter((change) => change.held);
  const kept = store.readNotes(state.path);
  const notes = notesOf(kept, stored, state);
  const page: PageEntry = {
    state,
    title: fullTitle(state),
    topic,
    address: pageAddress(state.path),
    versions: versions.map((version, index) => ({
      version,
      address: addresses.get(version.seen)!,
      repeats: version.hash === versions[index - 1]?.hash,
      doubt: held.some((change) => change.kind === 'wording' && change.before === version.seen) ? 'held' : discarded.has(`${state.path}@${version.seen}`) ? 'discarded' : undefined,
    })),
    changes: [],
    missed: [],
    kept,
  };
  page.missed = missedDays(page.versions, runs, state.path);
  page.changes = changes.filter((change) => !change.held).map((change): ChangeEntry => {
    const to = page.versions.findIndex(({ version }) => version.seen === change.before);
    // Copies from Common Crawl and the daily checks can overlap, so the text before is not always that of the version before.
    const from = page.versions.slice(0, Math.max(0, to)).findLast(({ version }) => version.hash === change.fromHash) ?? page.versions[to - 1];
    const apart = daysBetween(change.after, change.before);
    return {
      change,
      page,
      shown: change.important || change.kind !== 'wording',
      interval: isArchived(change) ? apart > 0 : apart > DAILY,
      ...(change.kind === 'wording' && to > 0 ? { from: from!, to: page.versions[to]! } : {}),
      account: { leads: [], others: 0 },
      swings: 1,
      superseded: false,
      // An event carries GOV.UK's explanation in its own note.
      notes: change.kind === 'wording' ? notesBetween(notes, change) : [],
    };
  });
  page.changes.sort(byDate);
  linkReturns(page.changes, page.versions);
  return { page, held };
}

/** Sentences that were added to several pages, whatever the day. */
function widespreadAdditions(changes: ChangeEntry[]): (text: string) => boolean {
  const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const pages = new Map<string, Set<string>>();
  for (const { change } of changes) {
    for (const block of change.blocks) {
      if (block.op !== 'added') continue;
      for (const sentence of block.after!.text.split(/(?<=[.?!])\s+/)) {
        const key = plain(sentence);
        pages.set(key, (pages.get(key) ?? new Set()).add(change.path));
      }
    }
  }
  return (text) => (pages.get(plain(text.split(/(?<=[.?!])\s+/)[0]!))?.size ?? 0) >= WIDESPREAD;
}

function toWeeks(runs: RunLog[], daily: ChangeEntry[]): Week[] {
  const [first, last] = [runs[0]!.date, runs.at(-1)!.date];
  const weeks: Week[] = [];
  for (let monday = weekStart(first); monday <= last; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    const days = Array.from({ length: 7 }, (_, offset) => addDays(monday, offset))
      .filter((date) => date >= first && date <= last)
      .map((date) => ({ day: date, run: runs.find((run) => run.date === date) }));
    // What an archived copy reveals belongs to no week.
    weeks.push({ monday, sunday, days, changes: daily.filter(({ change }) => day(change.before) >= monday && day(change.before) <= sunday) });
  }
  return weeks.reverse();
}

function toHeldRuns(held: StoredChange[]): HeldRun[] {
  const pages = new Map<string, Set<string>>();
  for (const { before, path } of held) pages.set(day(before), (pages.get(day(before)) ?? new Set()).add(path));
  return [...pages].sort(([a], [b]) => b.localeCompare(a)).map(([date, paths]) => ({ day: date, pages: paths.size }));
}

export function readRecord(store = new Store()): SiteRecord {
  const index = store.readIndex();
  const runs = readRuns(store);
  const lastCheck = runs.filter(succeeded).at(-1);
  if (!index || !lastCheck) throw new Error('There is no record to build from. Run the capture first.');

  const { topics } = readPages();
  const topicOf = new Map<TopicId, Topic>(topics.map((topic) => [topic.id, topic]));
  const runOf = new Map(runs.map((run) => [run.date, run]));
  const discarded = new Set(index.discarded);
  const read = index.pages.map((state) => toPage(store, state, topicOf.get(state.topic)!, runOf, discarded));
  const pages = read.map(({ page }) => page);
  const changes = pages.flatMap((page) => page.changes).sort(byDate);
  const isWidespread = widespreadAdditions(changes);
  for (const entry of changes) {
    entry.account = accountOf(entry.change, { from: entry.from?.version.blocks, to: entry.to?.version.blocks }, isWidespread);
  }
  const listed = changes.filter((entry) => !entry.superseded);
  const daily = listed.filter(({ change }) => !isArchived(change));
  return {
    topics, pages, changes, runs, lastCheck, daily,
    archived: listed.filter(({ change }) => isArchived(change)).sort(byEarliest),
    held: toHeldRuns(read.flatMap(({ held }) => held)),
    weeks: toWeeks(runs, daily),
  };
}
