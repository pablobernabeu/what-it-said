/**
 * Contracts shared by the engine, the page, the benchmark and the sister
 * project What It Said. The engine returns codes and positions only. Every
 * sentence that a person reads is written in `src/app/messages.ts`.
 */

/** Primary language subtag in lower case, such as 'en', 'es' or 'ur'. */
export type LangCode = string;

export type Mode = 'translation' | 'rewrite';

export type BlockKind = 'heading' | 'paragraph' | 'list-item' | 'table-cell' | 'footnote';

/** One paragraph-sized unit, as a reader finds it in the file. */
export interface Block {
  kind: BlockKind;
  /** May hold '\n' for a line break and '\t' for a tab. */
  text: string;
}

export type ReaderNote =
  | 'tracked-changes-accepted'
  | 'comments-ignored'
  | 'images-ignored'
  | 'text-boxes-included'
  | 'headers-footers-ignored';

export interface DocumentInput {
  lang: LangCode;
  blocks: Block[];
  /** Facts about the file that the page should tell the user. */
  notes?: ReaderNote[];
}

/** One sentence, or one short block such as a heading. `id` is its position. */
export interface Segment {
  id: number;
  block: number;
  kind: BlockKind;
  text: string;
}

/** A stretch of a segment, in UTF-16 units of `Segment.text`. */
export interface Span {
  segment: number;
  start: number;
  end: number;
}

export type CheckId =
  | 'number'
  | 'date'
  | 'time'
  | 'link'
  | 'negation'
  | 'obligation'
  | 'passage';

/**
 * 'strong' means that the two sides disagree on the same fact, that only one
 * of them is negative, or that a passage has no counterpart. 'weak' means that
 * a figure is only missing or only added, or that an innocent reason is likely.
 */
export type Strength = 'strong' | 'weak';

export type Change = 'changed' | 'missing' | 'added';

export type FindingNote =
  /** The values match after a conversion such as miles to kilometres. */
  | 'likely-conversion'
  /** The number of negation words differs, though both sides have some. */
  | 'count-differs'
  /** A word such as 'half' or 'double' may stand for the figure. */
  | 'may-be-in-words'
  /** The figure agrees and its unit, currency or sign does not: 5 mg and 5 g. */
  | 'unit-differs'
  /** The figure agrees and its limit is turned round: 'up to 5', 'at least 5'. */
  | 'limit-differs'
  /** Both values stand on both sides, in exchanged places. */
  | 'places-exchanged'
  /** Both sides name a weekday, and not the same one. */
  | 'weekday-differs';

export interface Finding {
  /** Stable within one comparison. */
  id: string;
  check: CheckId;
  change: Change;
  strength: Strength;
  /** What the finding rests on. */
  basis: 'rules' | 'back-translation';
  /** Index in `Comparison.pairs`. */
  pair: number;
  /** Empty when nothing on that side corresponds. */
  original: Span[];
  other: Span[];
  /** The text as written, for display. */
  originalValue?: string;
  otherValue?: string;
  note?: FindingNote;
}

/** Segments that correspond. One side is empty for a missing or added passage. */
export interface Pair {
  original: number[];
  other: number[];
  /** Confidence of the pairing, from 0 to 1. */
  score: number;
}

export type NotRunReason =
  /** No tested word list for this language. */
  | 'no-word-list'
  /** Needs the optional translation into English. */
  | 'needs-translation'
  /** Offered for rewrites only. */
  | 'rewrite-only';

export interface CheckRun {
  check: CheckId;
  ran: boolean;
  basis?: Finding['basis'];
  reason?: NotRunReason;
}

/**
 * English text for every segment of one side, in order. It is ignored unless
 * the other side is in English, and `compare` throws a RangeError when the
 * number of sentences differs from the number of segments.
 */
export interface BackTranslation {
  side: 'original' | 'other';
  sentences: string[];
}

export interface CompareOptions {
  mode: Mode;
  backTranslation?: BackTranslation;
}

/** Something about the two documents as a whole that the reader should know first. */
export type Warning =
  /** The two texts are the same, word for word. */
  | { kind: 'identical' }
  /** One side has nothing that corresponds to the end of the other. */
  | { kind: 'cut-off'; side: 'original' | 'other'; lastPair: number; missing: number }
  /** Too little corresponds for the two to be versions of one document. */
  | { kind: 'unrelated' };

export interface Comparison {
  mode: Mode;
  original: Segment[];
  other: Segment[];
  pairs: Pair[];
  findings: Finding[];
  checks: CheckRun[];
  warnings: Warning[];
}

/** Everything in one text that the checks can compare. */
export type FactKind =
  | 'number'
  | 'money'
  | 'percentage'
  | 'date'
  | 'time'
  | 'link'
  | 'email'
  | 'phone'
  | 'negation'
  | 'obligation'
  | 'condition';

export interface Fact {
  kind: FactKind;
  /** The text as written. */
  text: string;
  start: number;
  end: number;
  /** Comparable form: '1500', '2026-04-06', '17:30', 'must'. */
  value: string;
}

/**
 * Published results of the evaluation, written by `bench/` to
 * `public/evidence.json` and read by the page.
 */
export interface EvidenceRow {
  mode: Mode;
  lang: LangCode;
  check: CheckId;
  basis: Finding['basis'];
  /** The planted error, such as 'digit-changed' or 'negation-removed'. */
  error: string;
  corpus: string;
  planted: number;
  /** Errors that the page points to, as a main finding or as a hint. */
  caught: number;
  /** Errors that it points to as a main finding. */
  caughtStrong: number;
  /** Intact sentences checked, and how many of them were flagged. */
  intactSentences: number;
  intactFlagged: number;
  /** Intact documents checked, and false flags raised in all of them. */
  intactDocuments?: number;
  falseFlagsInDocuments?: number;
  falseFlagsInDocumentsStrong?: number;
  /** Fewer than 100 planted errors. */
  smallTest?: boolean;
}

export type Display = 'main' | 'hint' | 'off';

export interface LanguageStatus {
  lang: LangCode;
  name: string;
  nativeName: string;
  /** Download size of the translation model into English, if there is one. */
  modelBytes?: number;
  /** How each check is shown, by the release rule in `docs/DESIGN.md`. */
  display: Partial<Record<CheckId, Partial<Record<Finding['basis'], Display>>>>;
  /** The same for weak findings, which are hints or left out. */
  weakDisplay: Partial<Record<CheckId, Partial<Record<Finding['basis'], Display>>>>;
}

export interface Evidence {
  generated: string;
  engineVersion: string;
  releaseRule: { main: number; hint: number; sentences: number };
  languages: LanguageStatus[];
  rows: EvidenceRow[];
}
