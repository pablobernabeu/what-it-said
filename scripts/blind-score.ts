/**
 * Scores the answers of the blind check (`scripts/blind-check.ts`) against
 * the labels of the rules and of the model reader, in the measures of
 * docs/LABELS.md, and adds Cohen's kappa.
 *
 *   node scripts/blind-score.ts <answers.json> [--sample <file>] [--out <folder>]
 *
 * The figures are printed and written to score.md and score.json in the
 * folder, by default .cache/blind-check. The labels of the rules are those of
 * the day on which the sample was drawn, as in the table of docs/LABELS.md.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { isImportant } from '../src/history.ts';
import { readSample, SAMPLE_FILE, share } from '../src/site/label-check.ts';
import type { CheckedPassage, LabelSample } from '../src/site/label-check.ts';
import { LABEL_NAMES, quote, shorten } from '../src/site/words.ts';
import { PROJECT_DIR } from '../src/store.ts';
import type { ChangeLabel } from '../src/types.ts';
import { FORMAT, LABEL_ORDER } from './blind-check-client.ts';
import type { AnswerFile, GivenAnswer, Mode } from './blind-check-client.ts';
import { passageKey, sampleFingerprint } from './blind-check.ts';

export const OUT_DIR = join(PROJECT_DIR, '.cache', 'blind-check');
const LABELS_FILE = join(PROJECT_DIR, 'docs', 'LABELS.md');

/** One answered passage with what the person, the model reader and the rules said of it. */
export interface Row {
  position: number;
  passage: CheckedPassage;
  answer: GivenAnswer;
}

/** How often two judges said yes, alone and together. */
export interface Agreement {
  byPerson: number;
  byOther: number;
  both: number;
}

export interface Kappa {
  n: number;
  /** Passages on which both gave the same answer. */
  same: number;
  /** Undefined where both always gave one and the same answer, and chance explains everything. */
  kappa?: number;
  /** Approximate 95% interval, from the standard error of Cohen (1960). */
  low?: number;
  high?: number;
}

export interface Comparison {
  rules: Agreement & { kappa: Kappa };
  model: Agreement & { kappa: Kappa };
  /** The model reader in the place of the person, as in docs/LABELS.md, for comparison. */
  modelWithRules: { byModel: number; byRules: number; both: number; kappa: Kappa };
}

function fail(message: string): never {
  throw new Error(message);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Checks the downloaded file against the sample and joins each answer to its passage. */
export function joinAnswers(sample: LabelSample, raw: unknown): { file: AnswerFile; rows: Row[] } {
  if (!isObject(raw) || raw['format'] !== FORMAT || raw['version'] !== 1) fail('This is not a file of answers from the blind check.');
  const file = raw as unknown as AnswerFile;
  const fingerprint = sampleFingerprint(sample);
  if (file.sample !== fingerprint) fail(`These answers belong to the sample ${String(file.sample)}, not to ${fingerprint}.`);
  if (file.mode !== 'question' && file.mode !== 'labels') fail(`The mode '${String(file.mode)}' is unknown.`);
  if (!Array.isArray(file.answers)) fail('The file holds no list of answers.');
  const byKey = new Map(sample.passages.map((passage) => [passageKey(passage.id), passage]));
  const seen = new Set<string>();
  const rows = (file.answers as unknown[]).map((given): Row => {
    if (!isObject(given)) fail('An answer in the file is not an object.');
    const answer = given as unknown as GivenAnswer;
    const passage = byKey.get(answer.key) ?? fail(`The answer ${String(answer.key)} belongs to no passage of the sample.`);
    if (seen.has(answer.key)) fail(`The passage ${answer.key} has two answers.`);
    seen.add(answer.key);
    if (typeof answer.important !== 'boolean') fail(`The answer to ${answer.key} is neither yes nor no.`);
    if (file.mode === 'labels') {
      const labels = Array.isArray(answer.labels) ? answer.labels : [];
      if (labels.length === 0 || labels.some((label) => !LABEL_ORDER.includes(label))) fail(`The labels of ${answer.key} are missing or unknown.`);
    }
    return { position: answer.position, passage, answer: { ...answer, unsure: answer.unsure === true, seen: answer.seen === true } };
  });
  return { file, rows: rows.sort((a, b) => a.position - b.position) };
}

const agreement = (pairs: [person: boolean, other: boolean][]): Agreement => ({
  byPerson: pairs.filter(([person]) => person).length,
  byOther: pairs.filter(([, other]) => other).length,
  both: pairs.filter(([person, other]) => person && other).length,
});

/** Cohen's kappa for two judges who answer yes or no, with the large-sample standard error of Cohen (1960). */
export function cohenKappa(pairs: [boolean, boolean][]): Kappa {
  const n = pairs.length;
  const same = pairs.filter(([a, b]) => a === b).length;
  if (n === 0) return { n, same };
  const observed = same / n;
  const [first, second] = [pairs.filter(([a]) => a).length / n, pairs.filter(([, b]) => b).length / n];
  const chance = first * second + (1 - first) * (1 - second);
  if (chance === 1) return { n, same };
  const kappa = (observed - chance) / (1 - chance);
  const error = Math.sqrt((observed * (1 - observed)) / (n * (1 - chance) ** 2));
  return { n, same, kappa, low: Math.max(-1, kappa - 1.96 * error), high: Math.min(1, kappa + 1.96 * error) };
}

const modelImportant = (row: Row): boolean => row.passage.readerImportant;
const rulesImportant = (row: Row): boolean => isImportant(row.passage.rules);

/** 'More than a minor edit' for the person against the rules and against the model reader. */
export function compareImportant(rows: Row[]): Comparison {
  const against = (other: (row: Row) => boolean): Agreement & { kappa: Kappa } => {
    const pairs = rows.map((row): [boolean, boolean] => [row.answer.important, other(row)]);
    return { ...agreement(pairs), kappa: cohenKappa(pairs) };
  };
  const pairs = rows.map((row): [boolean, boolean] => [modelImportant(row), rulesImportant(row)]);
  const { byPerson: byModel, byOther: byRules, both } = agreement(pairs);
  return { rules: against(rulesImportant), model: against(modelImportant), modelWithRules: { byModel, byRules, both, kappa: cohenKappa(pairs) } };
}

export interface LabelLine {
  label: ChangeLabel;
  rules: Agreement;
  model: Agreement;
  kappa: Kappa;
}

/** One line for each label, where the person gave labels. */
export function compareLabels(rows: Row[]): LabelLine[] {
  return LABEL_ORDER.map((label) => {
    const person = (row: Row): boolean => row.answer.labels?.includes(label) ?? false;
    const modelPairs = rows.map((row): [boolean, boolean] => [person(row), row.passage.reader.includes(label)]);
    return {
      label,
      rules: agreement(rows.map((row) => [person(row), row.passage.rules.includes(label)])),
      model: agreement(modelPairs),
      kappa: cohenKappa(modelPairs),
    };
  });
}

/**
 * Passages of the sample that docs/LABELS.md quotes under 'Known mistakes',
 * where their verdict could have been read before the check. A quotation counts
 * when it stands in the passage's own words, in its words after the sentence
 * that introduces it, or, for a passage that moved, in the headings around it.
 */
export function quotedInLabels(passages: CheckedPassage[], markdown: string): Set<string> {
  const start = markdown.indexOf('## Known mistakes');
  if (start === -1) return new Set();
  const next = markdown.indexOf('\n## ', start + 1);
  const section = markdown.slice(start, next === -1 ? undefined : next);
  // The last part names passages outside the samples.
  const outside = section.indexOf('Found in the published record');
  const flat = (text: string): string => text.replace(/[‘’]/g, "'").replace(/\s+/g, ' ').toLowerCase();
  // An apostrophe inside a word, as in "you're", is no quotation mark.
  const known = flat(outside === -1 ? section : section.slice(0, outside)).replace(/(?<=\p{L})'(?=\p{L})/gu, '\u0001');
  const quotations = [...known.matchAll(/(?<![\p{L}\p{N}])'([^'\n]+?)'(?![\p{L}\p{N}])/gu)].map((match) => match[1]!.replaceAll('\u0001', "'")).filter((text) => text.length >= 8);
  return new Set(
    passages
      .filter((passage) => {
        const texts = [passage.before?.text, passage.after?.text].filter((text): text is string => text !== undefined).map(flat);
        const lead = passage.lead === undefined ? undefined : flat(passage.lead);
        const places = passage.op === 'moved' ? [...passage.context, ...(passage.contextBefore ?? [])].map(flat) : [];
        return quotations.some(
          (quotation) =>
            texts.some((text) => text.includes(quotation)) ||
            (lead !== undefined && !lead.includes(quotation) && texts.some((text) => `${lead} ${text}`.includes(quotation))) ||
            places.some((text) => text.includes(quotation)),
        );
      })
      .map((passage) => passage.id),
  );
}

export interface BlindScore {
  sample: string;
  mode: Mode;
  answered: number;
  total: number;
  started: string;
  saved: string;
  important: Comparison;
  labels?: LabelLine[];
  /** Positions of the passages that were quoted in docs/LABELS.md or marked as seen before. */
  setAside: { quoted: number[]; seen: number[] };
  /** The figures for 'more than a minor edit' without those passages. */
  blindOnly?: Comparison & { answered: number };
  unsure: number[];
}

export function scoreAnswers(sample: LabelSample, raw: unknown, labelsMarkdown = ''): { score: BlindScore; rows: Row[] } {
  const { file, rows } = joinAnswers(sample, raw);
  const quotedIds = quotedInLabels(sample.passages, labelsMarkdown);
  const quoted = rows.filter((row) => quotedIds.has(row.passage.id)).map((row) => row.position);
  const seen = rows.filter((row) => row.answer.seen).map((row) => row.position);
  const kept = rows.filter((row) => !quoted.includes(row.position) && !seen.includes(row.position));
  const score: BlindScore = {
    sample: file.sample,
    mode: file.mode,
    answered: rows.length,
    total: sample.passages.length,
    started: file.started,
    saved: file.saved,
    important: compareImportant(rows),
    ...(file.mode === 'labels' ? { labels: compareLabels(rows) } : {}),
    setAside: { quoted, seen },
    ...(kept.length < rows.length ? { blindOnly: { ...compareImportant(kept), answered: kept.length } } : {}),
    unsure: rows.filter((row) => row.answer.unsure).map((row) => row.position),
  };
  return { score, rows };
}

// The report -----------------------------------------------------------------

const decimal = (value: number): string => value.toFixed(2);

export function kappaText({ kappa, low, high }: Kappa): string {
  return kappa === undefined ? 'undefined' : `${decimal(kappa)} (${decimal(low!)} to ${decimal(high!)})`;
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
const OPS: Record<CheckedPassage['op'], string> = { added: 'added', removed: 'removed', changed: 'edited', moved: 'moved' };
/** The note that the model reader wrote down about the passage. The sample has it, the type of the site does not. */
const noteOf = (passage: CheckedPassage): string => (passage as CheckedPassage & { readerNote?: string }).readerNote ?? '';
const names = (labels: ChangeLabel[] | undefined): string => (labels ?? []).map((label) => LABEL_NAMES[label].toLowerCase()).join(', ');
const positions = (list: number[]): string => (list.length === 0 ? 'none' : list.join(', '));

function importantTable(comparison: Comparison, answered: number): string[] {
  const { rules, model, modelWithRules } = comparison;
  return [
    "| Compared with | More than a minor edit for them, and for the person too | More than a minor edit for the person, and for them too | Same answer | Cohen's kappa |",
    '|---|---|---|---|---|',
    `| The rules | ${share(rules.both, rules.byOther)} | ${share(rules.both, rules.byPerson)} | ${rules.kappa.same} of ${answered} | ${kappaText(rules.kappa)} |`,
    `| The model reader | ${share(model.both, model.byOther)} | ${share(model.both, model.byPerson)} | ${model.kappa.same} of ${answered} | ${kappaText(model.kappa)} |`,
    '',
    `For comparison, the model reader against the rules on the same passages: ${share(modelWithRules.both, modelWithRules.byRules)} of the rules' more-than-minor edits were so for the reader, and ${share(modelWithRules.both, modelWithRules.byModel)} of the reader's were found by the rules. Same answer ${modelWithRules.kappa.same} of ${answered}, kappa ${kappaText(modelWithRules.kappa)}.`,
  ];
}

function disagreements(rows: Row[], mode: Mode): string[] {
  const line = ({ position, passage, answer }: Row): string => {
    const block = passage.after ?? passage.before;
    const person = `Person: ${yesNo(answer.important)}${mode === 'labels' ? ` (${names(answer.labels)})` : ''}${answer.unsure ? ', unsure' : ''}.`;
    const model = `Model reader: ${yesNo(passage.readerImportant)} (${names(passage.reader)}), with the note ${quote(noteOf(passage))}.`;
    const rules = `Rules: ${yesNo(isImportant(passage.rules))} (${names(passage.rules)}).`;
    return `- ${position}. ${OPS[passage.op]} ${block?.kind ?? 'passage'} on ${passage.id.split('@')[0]}: ${quote(shorten(block?.text ?? '', 140))} ${person} ${model} ${rules}`;
  };
  const differ = rows.filter((row) => row.answer.important !== row.passage.readerImportant || row.answer.important !== isImportant(row.passage.rules));
  const out = ['## Where the person differs on more than a minor edit', '', ...(differ.length === 0 ? ['Nowhere.'] : differ.map(line))];
  if (mode === 'labels') {
    const labelled = rows.filter((row) => names(row.answer.labels) !== names(row.passage.reader));
    const label = ({ position, passage, answer }: Row): string => `- ${position}. Person: ${names(answer.labels)}. Model reader: ${names(passage.reader)}. Rules: ${names(passage.rules)}.`;
    out.push('', "## Where the person's labels differ from the model reader's", '', ...(labelled.length === 0 ? ['Nowhere.'] : labelled.map(label)));
  }
  return out;
}

export function report(score: BlindScore, rows: Row[], sample: LabelSample): string {
  const { answered, total, mode } = score;
  const out = [
    '# Blind check of the label sample',
    '',
    `${answered} of ${total} passages answered${mode === 'labels' ? ', with labels' : ', the question only'}, from ${score.started} to ${score.saved}. The sample (fingerprint ${score.sample}) was drawn on ${sample.drawn} and labelled by ${sample.reader}. The labels of the rules are those of the day on which it was drawn. The range in brackets is the 95% interval after Wilson, and for kappa the approximate interval after Cohen (1960).`,
  ];
  if (answered < total) out.push('', `Only ${answered} of ${total} passages are answered, so the figures cover those alone.`);
  out.push('', '## More than a minor edit', '', ...importantTable(score.important, answered));
  if (score.labels) {
    out.push(
      '',
      '## Labels',
      '',
      '| Label | Labels of the rules that the person gave too | Labels of the person that the rules gave too | Labels of the model reader that the person gave too | Labels of the person that the model reader gave too | Kappa, person and model reader |',
      '|---|---|---|---|---|---|',
      ...score.labels.map(({ label, rules, model, kappa }) => `| ${LABEL_NAMES[label]} | ${share(rules.both, rules.byOther)} | ${share(rules.both, rules.byPerson)} | ${share(model.both, model.byOther)} | ${share(model.both, model.byPerson)} | ${kappaText(kappa)} |`),
    );
  }
  const { quoted, seen } = score.setAside;
  out.push(
    '',
    '## Passages that may not have been read blind',
    '',
    `Quoted with their verdict under 'Known mistakes' in docs/LABELS.md: ${positions(quoted)}. Marked as seen before: ${positions(seen)}. Marked as unsure: ${positions(score.unsure)}.`,
  );
  if (score.blindOnly) out.push('', `Without the passages quoted or seen before, ${score.blindOnly.answered} remain:`, '', ...importantTable(score.blindOnly, score.blindOnly.answered));
  out.push('', ...disagreements(rows, mode), '');
  return out.join('\n');
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { sample: { type: 'string' }, out: { type: 'string' } } });
  const answersFile = positionals[0] ?? fail('Name the file of answers: node scripts/blind-score.ts <answers.json>');
  const sampleFile = resolve(values.sample ?? SAMPLE_FILE);
  const sample = readSample(sampleFile) ?? fail(`There is no sample with a named reader in ${sampleFile}.`);
  const { score, rows } = scoreAnswers(sample, JSON.parse(readFileSync(answersFile, 'utf8')), readFileSync(LABELS_FILE, 'utf8'));
  const text = report(score, rows, sample);
  const out = resolve(values.out ?? OUT_DIR);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'score.md'), text);
  const passages = rows.map(({ position, passage, answer }) => ({
    position,
    id: passage.id,
    person: { important: answer.important, ...(answer.labels ? { labels: answer.labels } : {}), unsure: answer.unsure, seen: answer.seen },
    model: { important: passage.readerImportant, labels: passage.reader },
    rules: { important: isImportant(passage.rules), labels: passage.rules },
  }));
  writeFileSync(join(out, 'score.json'), `${JSON.stringify({ ...score, passages }, null, 1)}\n`);
  console.log(text);
  console.log(`Written to ${relative(process.cwd(), join(out, 'score.md')) || 'score.md'} and score.json beside it.`);
}
