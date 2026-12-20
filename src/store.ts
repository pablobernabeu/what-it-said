/**
 * Reads and writes the record under `data/`.
 *
 * Files are laid out for people who read their history: one block of text per
 * line, keys in a fixed order. A quiet day touches only the index and that
 * day's run log. The file of a version is written when the wording is first
 * seen and once more when the wording is replaced, to close its dates. The
 * notes of a page are written when GOV.UK's change history gains, loses or
 * rewords an entry.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Change, ChangeNote, KeptNote, PagesFile, PageVersion, RunLog, TextBlock, TopicId } from './types.ts';

export const PROJECT_DIR = fileURLToPath(new URL('..', import.meta.url));
const DATA_DIR = join(PROJECT_DIR, 'data');

type PublicDates = Pick<PageVersion, 'publicUpdatedAt' | 'latestChangeNote'>;

/**
 * A version as stored. The dates of `PageVersion` are those of the day on which
 * the wording was first seen. `closing` holds them as last confirmed, when
 * GOV.UK moved them during the life of the wording.
 */
export interface StoredVersion extends PageVersion {
  closing?: PublicDates;
}

/** The public dates that stood beside a wording just before it was replaced. */
export const closingDates = (version: StoredVersion): PublicDates =>
  version.closing ?? { publicUpdatedAt: version.publicUpdatedAt, latestChangeNote: version.latestChangeNote };

/** Ends the life of a version, with the dates that applied at the end. */
export function closeVersion(version: StoredVersion, lastConfirmed: string, dates: PublicDates): StoredVersion {
  const { closing: _closing, ...open } = version;
  const unmoved =
    dates.publicUpdatedAt === version.publicUpdatedAt &&
    JSON.stringify(dates.latestChangeNote) === JSON.stringify(version.latestChangeNote);
  return unmoved ? { ...open, lastConfirmed } : { ...open, lastConfirmed, closing: dates };
}

export type StoredChange = Change;

const noteKey = ({ date, note }: ChangeNote): string => JSON.stringify([date, note]);

/** Newest first. Notes of the same date stand by the reading that first held them, and then by their words. */
const byNoteDate = (a: KeptNote, b: KeptNote): number =>
  b.date.localeCompare(a.date) || a.firstSeen.localeCompare(b.firstSeen) || a.note.localeCompare(b.note);

/**
 * Adds one reading of GOV.UK's change history to the notes kept for a page.
 * A note that the reading lacks stays, with the moment at which it was first
 * missed, since GOV.UK's editors can remove or reword notes. A note that comes
 * back loses that mark, so that a reading with a gap does not mark the history
 * for good. The list stays the same when nothing changed, so that its file is
 * not written again.
 */
export function keepNotes(kept: KeptNote[], read: ChangeNote[], at: string): KeptNote[] {
  const present = new Set(read.map(noteKey));
  const known = new Set(kept.map(noteKey));
  const carried = kept.map(({ date, note, firstSeen, goneBy }): KeptNote => {
    const gone = present.has(noteKey({ date, note })) ? undefined : (goneBy ?? at);
    return gone ? { date, note, firstSeen, goneBy: gone } : { date, note, firstSeen };
  });
  const added = read.filter((entry) => !known.has(noteKey(entry))).map(({ date, note }): KeptNote => ({ date, note, firstSeen: at }));
  return [...carried, ...added].sort(byNoteDate);
}

export type PageStatus = 'live' | 'withdrawn' | 'redirected' | 'removed';

/** The latest state of one page, as kept in `data/index.json`. */
export interface PageState {
  path: string;
  topic: TopicId;
  title: string;
  documentType: string;
  status: PageStatus;
  redirectedTo?: string;
  /** When the record of this page begins. */
  firstSeen: string;
  /** When the current wording was first seen. Names its version file. */
  seen: string;
  /** When the current wording was last confirmed. */
  lastConfirmed: string;
  /** Last check of a page that has no text any more, because it was redirected or removed. */
  lastChecked?: string;
  hash: string;
  publicUpdatedAt: string | null;
  latestChangeNote: PageVersion['latestChangeNote'];
  /** How many wordings the record holds. A text that two sources saw in turn counts once. */
  versions: number;
  /** How many changes it holds, without those that wait for a decision. */
  changes: number;
  /** Changes that wait for a decision, see `Change.held`. */
  held?: number;
  /** When the newest change was first seen. */
  lastChange: string | null;
  /** The newest move of the public date or change history that came without a change of wording. */
  dateMovedAlone?: { seen: string; from: string | null; to: string | null };
  /** Set while the page cannot be read. */
  failing?: { since: string; reason: string };
}

export interface RecordIndex {
  updated: string;
  /** Version of the extraction rules behind the newest texts. */
  extractor: number;
  /**
   * Moments at which the extraction rules changed. Differences between a text
   * taken before and one taken after such a moment are not changes of wording.
   */
  rulesChanged: string[];
  /**
   * Ids of changes that a person has looked at and dropped, because a fault or
   * a new template had made them. A rebuild leaves them out as well.
   */
  discarded?: string[];
  pages: PageState[];
}

const MAX_NAME = 90;

/**
 * Folder name for a GOV.UK path: '/guidance/adjusted-net-income' becomes
 * 'guidance__adjusted-net-income'. Long names are cut and closed with a
 * checksum, since some publications would exceed the limits of file systems.
 */
export function safeName(path: string): string {
  const name = path.replace(/^\/+|\/+$/g, '').toLowerCase().replace(/\//g, '__').replace(/[^a-z0-9_.-]/g, '-');
  if (name.length <= MAX_NAME) return name;
  const checksum = createHash('sha256').update(path).digest('hex').slice(0, 8);
  return `${name.slice(0, MAX_NAME - 10)}--${checksum}`;
}

/** '2026-12-16T05:17:03Z' becomes '20261216T051703Z.json'. */
export function versionFileName(seen: string): string {
  return `${seen.replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '')}.json`;
}

export function timestamp(milliseconds: number): string {
  return new Date(Math.floor(milliseconds / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

/** JSON with one line per entry down to the given depth. Lists of plain values stay on one line. */
function readableJson(value: unknown, depth: number): string {
  const write = (node: unknown, level: number): string => {
    const compact = (): string => JSON.stringify(node);
    if (node === null || typeof node !== 'object' || level >= depth) return compact();
    const indent = '  '.repeat(level + 1);
    const close = `\n${'  '.repeat(level)}`;
    if (Array.isArray(node)) {
      if (node.every((entry) => entry === null || typeof entry !== 'object')) return compact();
      return `[\n${node.map((entry) => indent + write(entry, level + 1)).join(',\n')}${close}]`;
    }
    const entries = Object.entries(node).filter(([, entry]) => entry !== undefined);
    if (entries.length === 0) return '{}';
    return `{\n${entries.map(([key, entry]) => `${indent}${JSON.stringify(key)}: ${write(entry, level + 1)}`).join(',\n')}${close}}`;
  };
  return `${write(value, 0)}\n`;
}

/** Writes beside the target first, so that an interrupted run leaves no half file. */
function writeFile(file: string, content: string): void {
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file) && readFileSync(file, 'utf8') === content) return;
  const draft = `${file}.part`;
  writeFileSync(draft, content);
  renameSync(draft, file);
}

const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T;

export function readPages(file = join(PROJECT_DIR, 'config', 'pages.json')): PagesFile {
  return readJson<PagesFile>(file);
}

/** The keys of a version in the order in which a person would read them. */
function inOrder(version: StoredVersion): StoredVersion {
  const { path, title, documentType, source, seen, lastConfirmed, publicUpdatedAt, latestChangeNote, closing, sentOutAt, warc, repeats, hash, blocks } = version;
  return {
    path, title, documentType, source, seen, lastConfirmed, publicUpdatedAt, latestChangeNote, closing, sentOutAt, warc, repeats, hash,
    blocks: blocks.map(({ kind, level, text, links }): TextBlock => ({ kind, level, text, links })),
  };
}

export class Store {
  readonly dir: string;

  constructor(dir: string = DATA_DIR) {
    this.dir = dir;
  }

  private pageDir(path: string): string {
    return join(this.dir, 'pages', safeName(path));
  }

  /** All versions of a page, oldest first. */
  readVersions(path: string): StoredVersion[] {
    const dir = join(this.pageDir(path), 'versions');
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => readJson<StoredVersion>(join(dir, name)));
  }

  /** The version with the latest text, or undefined for a page without any. */
  newestVersion(path: string): StoredVersion | undefined {
    const dir = join(this.pageDir(path), 'versions');
    const name = existsSync(dir) ? readdirSync(dir).filter((entry) => entry.endsWith('.json')).sort().at(-1) : undefined;
    return name === undefined ? undefined : readJson<StoredVersion>(join(dir, name));
  }

  readVersion(path: string, seen: string): StoredVersion {
    return readJson<StoredVersion>(join(this.pageDir(path), 'versions', versionFileName(seen)));
  }

  writeVersion(version: StoredVersion): void {
    writeFile(join(this.pageDir(version.path), 'versions', versionFileName(version.seen)), readableJson(inOrder(version), 2));
  }

  removeVersion(version: PageVersion): void {
    rmSync(join(this.pageDir(version.path), 'versions', versionFileName(version.seen)), { force: true });
  }

  /** Changes of a page, newest first. */
  readChanges(path: string): StoredChange[] {
    const file = join(this.pageDir(path), 'changes.json');
    return existsSync(file) ? readJson<StoredChange[]>(file) : [];
  }

  writeChanges(path: string, changes: StoredChange[]): void {
    const newestFirst = [...changes].sort((a, b) => b.before.localeCompare(a.before));
    const file = join(this.pageDir(path), 'changes.json');
    if (newestFirst.length === 0) rmSync(file, { force: true });
    else writeFile(file, readableJson(newestFirst, 3));
  }

  /**
   * GOV.UK's change history of a page, as far as the record has read it in
   * full, newest first. Empty for a page whose history has never held a note,
   * and for readings made before the record kept whole histories.
   */
  readNotes(path: string): KeptNote[] {
    const file = join(this.pageDir(path), 'notes.json');
    return existsSync(file) ? readJson<KeptNote[]>(file) : [];
  }

  /** One note per line, so that a new note is a new line in the history of the file. */
  writeNotes(path: string, notes: KeptNote[]): void {
    const file = join(this.pageDir(path), 'notes.json');
    if (notes.length === 0) rmSync(file, { force: true });
    else writeFile(file, readableJson([...notes].sort(byNoteDate), 1));
  }

  readIndex(): RecordIndex | null {
    const file = join(this.dir, 'index.json');
    return existsSync(file) ? readJson<RecordIndex>(file) : null;
  }

  writeIndex(index: RecordIndex): void {
    writeFile(join(this.dir, 'index.json'), readableJson(index, 2));
  }

  readRun(date: string): RunLog | null {
    const file = join(this.dir, 'runs', `${date}.json`);
    return existsSync(file) ? readJson<RunLog>(file) : null;
  }

  writeRun(run: RunLog): void {
    writeFile(join(this.dir, 'runs', `${run.date}.json`), readableJson(run, 2));
  }
}
