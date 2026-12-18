/**
 * How far the rules for labels agree with a reading of a random sample of real
 * changes. The reader, whom the sample names, labelled each passage before
 * being shown what the rules said.
 *
 *   node src/site/label-check.ts        prints the table for docs/LABELS.md
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { labelBlockChange } from '../labels.ts';
import { isImportant } from '../history.ts';
import { PROJECT_DIR } from '../store.ts';
import type { BlockChange, ChangeLabel } from '../types.ts';
import { LABEL_NAMES } from './words.ts';

export interface CheckedPassage extends Omit<BlockChange, 'labels'> {
  /** Id of the change and number of the passage within it. */
  id: string;
  reader: ChangeLabel[];
  /** The reader's answer to: does it alter what somebody must do, pay or receive, or by when? */
  readerImportant: boolean;
  /** What the rules said when the sample was drawn. */
  rules: ChangeLabel[];
}

export interface LabelSample {
  /** Who or what did the reading: 'Claude Opus 5.5 (claude-opus-5-5)'. */
  reader: string;
  drawn: string;
  /** Changed passages from which the sample was drawn. Those read while the rules were written are left out. */
  population: number;
  passages: CheckedPassage[];
}

export interface Score {
  name: string;
  /** Passages to which the reader gave the label. */
  byReader: number;
  byRules: number;
  both: number;
}

export const SAMPLE_FILE = join(PROJECT_DIR, 'docs', 'labels-sample.json');

/** A sample that does not name its reader is not used, because the figures mean nothing without that. */
export function readSample(file = SAMPLE_FILE): LabelSample | undefined {
  const sample = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Partial<LabelSample>) : undefined;
  return sample?.reader ? (sample as LabelSample) : undefined;
}

const score = (name: string, pairs: [reader: boolean, rules: boolean][]): Score => ({
  name,
  byReader: pairs.filter(([reader]) => reader).length,
  byRules: pairs.filter(([, rules]) => rules).length,
  both: pairs.filter(([reader, rules]) => reader && rules).length,
});

/** One line for 'important' and one for each label. `labelsOf` decides which run of the rules is judged. */
export function scores({ passages }: LabelSample, labelsOf: (passage: CheckedPassage) => ChangeLabel[] = (passage) => passage.rules): Score[] {
  const judged = passages.map((passage) => ({ passage, labels: labelsOf(passage) }));
  return [
    score('More than a minor edit', judged.map(({ passage, labels }) => [passage.readerImportant, isImportant(labels)])),
    ...(Object.keys(LABEL_NAMES) as ChangeLabel[]).map((label) =>
      score(LABEL_NAMES[label], judged.map(({ passage, labels }) => [passage.reader.includes(label), labels.includes(label)])),
    ),
  ];
}

/** The 95% interval of a proportion after Wilson, which also holds for small samples and for shares near 100%. */
export function interval(part: number, whole: number): [low: number, high: number] {
  const z = 1.96;
  const [rate, spread] = [part / whole, z * z / whole];
  const middle = rate + spread / 2;
  const reach = z * Math.sqrt((rate * (1 - rate)) / whole + spread / (4 * whole));
  return [(middle - reach) / (1 + spread), (middle + reach) / (1 + spread)];
}

/** '27 of 30: 90% (74 to 97%)' */
export function share(part: number, whole: number): string {
  if (whole === 0) return 'none';
  const percent = (rate: number): number => Math.round(100 * rate);
  const [low, high] = interval(part, whole);
  return `${part} of ${whole}: ${percent(part / whole)}% (${percent(low)} to ${percent(high)}%)`;
}

function table(title: string, lines: Score[]): string {
  const rows = lines.map(({ name, byReader, byRules, both }) => `| ${name} | ${share(both, byRules)} | ${share(both, byReader)} |`);
  return [`${title}\n`, '| Label | Labels of the rules that the reader gave too | Labels of the reader that the rules gave too |', '|---|---|---|', ...rows, ''].join('\n');
}

if (import.meta.main) {
  const sample = readSample();
  if (!sample) throw new Error(`There is no sample with a named reader in ${SAMPLE_FILE}.`);
  console.log(`${sample.passages.length} of ${sample.population} changed passages, drawn on ${sample.drawn} and read by ${sample.reader}. 95% intervals in brackets.\n`);
  console.log(table('As the rules stood when the sample was drawn', scores(sample)));
  console.log(table('As the rules stand now', scores(sample, labelBlockChange)));
}
