/** Contracts between capture, comparison and the site. */

export type TopicId =
  | 'benefits'
  | 'visas'
  | 'work'
  | 'tax'
  | 'housing'
  | 'students-childcare'
  | 'health'
  | 'courts-debt-records';

export interface Topic {
  id: TopicId;
  name: string;
  summary: string;
}

/** One entry of `config/pages.json`. */
export interface PageConfig {
  /** GOV.UK path with its leading slash. */
  path: string;
  topic: TopicId;
  /** Among the first to be back-filled with copies from Common Crawl. */
  backfill?: boolean;
}

export interface PagesFile {
  topics: Topic[];
  pages: PageConfig[];
}

export type TextBlockKind = 'part' | 'heading' | 'paragraph' | 'list-item' | 'table-row' | 'callout';

export interface TextBlock {
  kind: TextBlockKind;
  /** Visible text, with white space collapsed. */
  text: string;
  /** Heading level, where it applies. */
  level?: number;
  /** Links inside the block, in order. */
  links?: { text: string; href: string }[];
}

export type Source = 'govuk-content-api' | 'common-crawl';

export interface WarcPlace {
  /** When the crawler read the page, ISO 8601 in UTC. */
  time: string;
  /** GOV.UK path, in lower case and without a closing slash. */
  path: string;
  crawl: string;
  /** Path below https://data.commoncrawl.org/. */
  file: string;
  offset: number;
  length: number;
}

/** One entry of the change history that GOV.UK keeps for a page. */
export interface ChangeNote {
  /** The date that GOV.UK gives the note, ISO 8601 in UTC. */
  date: string;
  note: string;
}

/**
 * An entry of GOV.UK's change history as the record keeps it, in
 * `data/pages/<page>/notes.json`. A note stays in the record after GOV.UK has
 * removed or reworded it.
 */
export interface KeptNote extends ChangeNote {
  /** The first reading whose change history held the note. */
  firstSeen: string;
  /** The first reading whose change history no longer held it. */
  goneBy?: string;
}

export interface PageVersion {
  path: string;
  title: string;
  documentType: string;
  source: Source;
  /** When this wording was first seen, ISO 8601 in UTC. */
  seen: string;
  /** When this wording was last confirmed. */
  lastConfirmed: string;
  /**
   * The last major update in GOV.UK's data. Most kinds of page do not show it
   * to readers: see `dateShown` in `src/document-types.ts`. On guides it does
   * not always move when a note is added to the change history.
   */
  publicUpdatedAt: string | null;
  /** The newest entry of the page's change history, where it has one. */
  latestChangeNote: ChangeNote | null;
  /**
   * When GOV.UK had last sent the page out, for any reason, at the moment this
   * wording was first seen. The wording is therefore no younger than this.
   */
  sentOutAt?: string;
  /**
   * Set when the version before holds the same text. Copies of Common Crawl and
   * the daily checks are stored apart, so one wording can have a version from each.
   */
  repeats?: boolean;
  /** Where the records of Common Crawl lie that this version was read from. */
  warc?: WarcPlace[];
  /** SHA-256 of the text and links of `blocks`. */
  hash: string;
  blocks: TextBlock[];
}

export type ChangeLabel =
  | 'amount'
  | 'date'
  | 'obligation'
  | 'condition'
  | 'negation'
  | 'contact'
  | 'link'
  | 'wording';

/** Words of a block, marked as kept, removed or added. */
export interface WordDiff {
  op: 'same' | 'removed' | 'added';
  text: string;
}

export interface BlockChange {
  /**
   * 'moved' means that the passage stands on both sides in another place. It
   * counts as a change only where its heading or lead-in gives it another sense.
   */
  op: 'changed' | 'removed' | 'added' | 'moved';
  /** The nearest part title and heading above, for orientation. */
  context: string[];
  /**
   * The headings above the old place: for every passage that moved, and for an
   * edited one that now stands under another heading or lead-in. A passage that
   * moved under the same heading has the present headings here, also when the
   * heading was edited, since that edit is a change of its own.
   */
  contextBefore?: string[];
  /** The sentence that introduces a list item: 'You can claim if:'. */
  lead?: string;
  /** The sentence that introduced it at the old place. */
  leadBefore?: string;
  /** For a heading or a lead-in that moved, how many unaltered passages below it moved along. */
  along?: number;
  /**
   * For a removed or an added passage: the same words also stand elsewhere in
   * the version that lacks them here, so they neither vanished nor are new.
   */
  elsewhere?: boolean;
  before?: TextBlock;
  after?: TextBlock;
  diff: WordDiff[];
  labels: ChangeLabel[];
}

export type PublicDateMoved =
  /** The public date or the change history moved with the wording. */
  | 'yes'
  /** The wording changed and neither of them did. */
  | 'no'
  /** One of the two versions carries no usable date. */
  | 'unknown';

export interface Change {
  /** `<path>@<timestamp of the new version>`. */
  id: string;
  path: string;
  title: string;
  topic: TopicId;
  kind: 'wording' | 'withdrawn' | 'redirected' | 'removed' | 'restored';
  source: Source;
  /** The last time the earlier wording was seen. */
  after: string;
  /** The first time the new wording was seen. */
  before: string;
  publicDateMoved: PublicDateMoved;
  publicDateBefore: string | null;
  publicDateAfter: string | null;
  /**
   * For a wording change, the newest note of the change history when that
   * moved and the note is younger than the earlier wording. For a withdrawn
   * page, GOV.UK's explanation. Other notes dated in the interval are not
   * stored with the change: the site finds them in the notes of the page.
   */
  changeNote?: string;
  labels: ChangeLabel[];
  /**
   * True when a label other than link, contact or wording applies, and for
   * every kind other than 'wording'.
   */
  important: boolean;
  /** Where the page now leads, for a redirect. */
  redirectedTo?: string;
  blocks: BlockChange[];
  fromHash: string;
  toHash: string;
  /**
   * Set when the new wording had stood on the page before: the moment at which
   * the version that held it then was first seen. The earlier wording is back.
   */
  returned?: string;
  /**
   * Set when a run changed too many pages at once to be trusted. The site
   * leaves the change out until a person releases it.
   */
  held?: boolean;
}

/**
 * What the checks of one day came to. A page counts as checked when any run of
 * the day read it, and as failed when none did.
 */
export interface RunLog {
  date: string;
  started: string;
  finished: string;
  checked: number;
  /** Pages with a change that counts. */
  changed: string[];
  /** Pages with changes that wait for a decision, see `Change.held`. */
  held?: string[];
  /** Pages whose changes were looked at and found to be none of GOV.UK's editing. */
  discarded?: string[];
  failed: { path: string; reason: string }[];
  /** The single runs, on a day with more than one. */
  runs?: { started: string; finished: string; checked: number; failed: number }[];
}
