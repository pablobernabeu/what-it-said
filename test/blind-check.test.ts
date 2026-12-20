import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { answer, answerFile, begin, freshState, restore, step, toggleFlag, toggleLabel, unlabelled } from '../scripts/blind-check-client.ts';
import type { AnswerFile, Payload } from '../scripts/blind-check-client.ts';
import { blindPage, passageKey, QUESTION, sampleFingerprint } from '../scripts/blind-check.ts';
import { cohenKappa, kappaText, quotedInLabels, scoreAnswers } from '../scripts/blind-score.ts';
import { readSample, SAMPLE_FILE, scores } from '../src/site/label-check.ts';
import type { CheckedPassage, LabelSample } from '../src/site/label-check.ts';
import { LABEL_NAMES } from '../src/site/words.ts';
import type { ChangeLabel } from '../src/types.ts';

const sample = readSample()!;
const page = await blindPage(sample);
const payloadOf = (markup: string): Payload => JSON.parse(/<script type="application\/json" id="data">(.*?)<\/script>/s.exec(markup)![1]!) as Payload;
const payload = payloadOf(page);
const words = (pieces: { text: string }[] | undefined): string | undefined => pieces?.map((piece) => piece.text).join('');

test('the page holds all 100 passages of the sample, each once, with the words before and after', () => {
  assert.equal(sample.passages.length, 100);
  assert.equal(payload.items.length, 100);
  assert.equal(payload.sample, sampleFingerprint(sample));
  const byKey = new Map(payload.items.map((item) => [item.key, item]));
  assert.equal(byKey.size, 100);
  for (const passage of sample.passages) {
    const item = byKey.get(passageKey(passage.id));
    assert.ok(item, passage.id);
    assert.equal(item.page, passage.id.split('@')[0]);
    assert.equal(item.op, passage.op);
    assert.deepEqual(item.context, passage.context);
    assert.equal(words(item.before), passage.before?.text);
    assert.equal(words(item.after), passage.after?.text);
  }
  // Shuffled, but the same for everybody.
  assert.notDeepEqual(payload.items.map((item) => item.key), sample.passages.map((passage) => passageKey(passage.id)));
});

test('the page asks the question of the sample and offers the eight labels', () => {
  const question = (JSON.parse(readFileSync(SAMPLE_FILE, 'utf8')) as { question: string }).question;
  assert.ok(question.toLowerCase().includes(QUESTION.toLowerCase()));
  assert.ok(page.includes(QUESTION));
  assert.equal(page.match(/<button type="button" data-label=/g)?.length, 8);
  for (const name of Object.values(LABEL_NAMES)) assert.ok(page.includes(name), name);
});

test('the page holds no label or verdict of the rules or the reader, nor anything to tell them by', async () => {
  // Whatever the sample says about its passages, the page stays the same, byte for byte.
  const turned = (labels: ChangeLabel[]): ChangeLabel[] => (labels.includes('wording') ? ['amount', 'negation'] : ['wording']);
  const scrambled = {
    ...sample,
    passages: sample.passages.map((passage) => ({ ...passage, reader: turned(passage.reader), readerImportant: !passage.readerImportant, readerNote: 'scrambled', rules: turned(passage.rules) })),
  } as LabelSample;
  assert.equal(await blindPage(scrambled), page);
  for (const name of ['readerImportant', 'readerNote', '"reader"', '"rules"']) assert.ok(!page.includes(name), name);
  for (const passage of sample.passages as (CheckedPassage & { readerNote: string })[]) {
    assert.ok(!page.includes(passage.id), passage.id);
    assert.ok(!page.includes(passage.readerNote), passage.readerNote);
  }
  const allowed = new Set(['key', 'page', 'op', 'kind', 'context', 'contextBefore', 'lead', 'leadBefore', 'along', 'elsewhere', 'before', 'after', 'links']);
  for (const item of payload.items) {
    for (const field of Object.keys(item)) assert.ok(allowed.has(field), field);
    assert.match(item.key, /^[0-9a-f]{12}$/);
  }
});

test('the page needs no network and its script can run', () => {
  assert.match(page, /default-src 'none'/);
  assert.ok(!/(?:src|href)="https?:/i.test(page));
  assert.ok(!/url\((?!data:)/.test(page));
  const script = /<script>\n([\s\S]*?)<\/script>/.exec(page)![1]!;
  assert.doesNotThrow(() => new Script(script));
});

test('the page keeps to its order, wants a label first, and downloads only what was answered', () => {
  const items = payload.items.slice(0, 3);
  let state = begin(items, freshState('fingerprint'), 'labels', '2026-12-19T10:00:00.000Z');
  assert.equal(answer(items, state, true, '2026-12-19T10:01:00.000Z').problem, 'Please choose at least one label first.');
  state = toggleLabel(items, toggleLabel(items, toggleLabel(items, state, 'date'), 'amount'), 'date');
  state = toggleFlag(items, state, 'unsure');
  const first = answer(items, state, true, '2026-12-19T10:01:00.000Z');
  assert.equal(first.problem, undefined);
  state = first.state;
  assert.equal(state.position, 1);
  // Not past the first passage without an answer, and not before the first.
  assert.equal(step(items, state, 1).state.position, 1);
  state = step(items, step(items, state, -1).state, -1).state;
  assert.equal(state.position, 0);
  state = answer(items, state, false, '2026-12-19T10:02:00.000Z').state;
  assert.equal(begin(items, state, 'question', '2026-12-19T10:03:00.000Z').mode, 'labels');
  const file = answerFile(items, state, 7, '2026-12-19T10:04:00.000Z');
  assert.deepEqual(file?.answers, [{ position: 1, key: items[0]!.key, important: false, labels: ['amount'], unsure: true, seen: false, at: '2026-12-19T10:02:00.000Z' }]);
  assert.deepEqual(restore(JSON.stringify(state), 'fingerprint', items), state);
  assert.deepEqual(restore(JSON.stringify(state), 'another', items), freshState('another'));
  assert.deepEqual(restore('{', 'fingerprint', items), freshState('fingerprint'));
});

test('answers whose labels were all taken back are not downloaded, since the scorer would refuse them', () => {
  const items = payload.items.slice(0, 2);
  let state = begin(items, freshState('fingerprint'), 'labels', '2026-12-19T10:00:00.000Z');
  state = answer(items, toggleLabel(items, state, 'link'), true, '2026-12-19T10:01:00.000Z').state;
  state = toggleLabel(items, step(items, state, -1).state, 'link');
  assert.equal(unlabelled(answerFile(items, state, 7, '2026-12-19T10:02:00.000Z')!)?.position, 1);
  state = toggleLabel(items, state, 'date');
  assert.equal(unlabelled(answerFile(items, state, 7, '2026-12-19T10:03:00.000Z')!), undefined);
  const question = answer(items, begin(items, freshState('fingerprint'), 'question', '2026-12-19T10:00:00.000Z'), false, '2026-12-19T10:01:00.000Z').state;
  assert.equal(unlabelled(answerFile(items, question, 7, '2026-12-19T10:02:00.000Z')!), undefined);
});

// An invented sample of ten passages, and answers to it --------------------------

const invented = (n: number, reader: ChangeLabel[], readerImportant: boolean, rules: ChangeLabel[]): CheckedPassage =>
  ({
    id: `/invented-page@2026-12-19T00:00:00Z#${n}`,
    op: 'added',
    context: ['Invented heading'],
    after: { kind: 'paragraph', text: `Invented sentence number ${n}.` },
    diff: [{ op: 'added', text: `Invented sentence number ${n}.` }],
    reader,
    readerImportant,
    readerNote: `note ${n}`,
    rules,
  }) as CheckedPassage;

const small: LabelSample = {
  reader: 'An invented reader',
  drawn: '2026-12-19',
  population: 10,
  passages: [
    invented(1, ['amount'], true, ['amount']),
    invented(2, ['obligation'], true, ['wording']),
    invented(3, ['wording'], false, ['condition']),
    invented(4, ['wording'], false, ['link']),
    invented(5, ['link'], false, ['wording']),
    invented(6, ['condition'], true, ['obligation']),
    invented(7, ['date'], true, ['date', 'link']),
    invented(8, ['contact'], false, ['contact']),
    invented(9, ['wording'], false, ['negation']),
    invented(10, ['wording'], false, ['wording']),
  ],
};

// The person: yes for 1, 2, 3, 7 and 10; unsure about 3; has seen 10 before.
const person: [important: boolean, labels: ChangeLabel[]][] = [
  [true, ['amount']],
  [true, ['obligation', 'condition']],
  [true, ['condition']],
  [false, ['wording']],
  [false, ['link']],
  [false, ['wording']],
  [true, ['date']],
  [false, ['contact']],
  [false, ['negation']],
  [true, ['condition']],
];

const answers = (count = 10): AnswerFile => ({
  format: 'what-it-said-blind-check',
  version: 1,
  sample: sampleFingerprint(small),
  order: 1,
  mode: 'labels',
  started: '2026-12-19T10:00:00.000Z',
  saved: '2026-12-19T11:00:00.000Z',
  answers: person.slice(0, count).map(([important, labels], index) => ({
    position: index + 1,
    key: passageKey(small.passages[index]!.id),
    important,
    labels,
    unsure: index === 2,
    seen: index === 9,
    at: '2026-12-19T10:30:00.000Z',
  })),
});

test("Cohen's kappa is worked out as by hand", () => {
  const pairs = (a: string, b: string): [boolean, boolean][] => [...a].map((sign, index) => [sign === 'y', b[index] === 'y']);
  // Agreement 0.7, agreement by chance 0.5.
  const kappa = cohenKappa(pairs('yyynnnynny', 'yynnnyynnn'));
  assert.equal(kappa.same, 7);
  assert.ok(Math.abs(kappa.kappa! - 0.4) < 1e-12);
  assert.equal(kappaText(kappa), '0.40 (-0.17 to 0.97)');
  assert.equal(kappaText(cohenKappa(pairs('yyyy', 'yyyy'))), 'undefined');
  assert.equal(cohenKappa(pairs('yn', 'ny')).kappa, -1);
});

test('the answers are scored against the rules and the model reader as in docs/LABELS.md', () => {
  const { score } = scoreAnswers(small, answers());
  assert.equal(score.answered, 10);
  const { rules, model, modelWithRules } = score.important;
  // Of the 4 that the model reader called more than a minor edit, the person did too for 3; of the person's 5, the reader shared 3.
  assert.deepEqual([model.both, model.byOther, model.byPerson, model.kappa.same], [3, 4, 5, 7]);
  assert.equal(kappaText(model.kappa), '0.40 (-0.17 to 0.97)');
  assert.deepEqual([rules.both, rules.byOther, rules.byPerson, rules.kappa.same], [3, 5, 5, 6]);
  assert.equal(kappaText(rules.kappa), '0.20 (-0.41 to 0.81)');
  assert.deepEqual([modelWithRules.both, modelWithRules.byRules, modelWithRules.byModel, modelWithRules.kappa.same], [3, 5, 4, 7]);
  const condition = score.labels!.find((line) => line.label === 'condition')!;
  assert.deepEqual(condition.rules, { byPerson: 3, byOther: 1, both: 1 });
  assert.deepEqual(condition.model, { byPerson: 3, byOther: 1, both: 0 });
  assert.ok(Math.abs(condition.kappa.kappa! - (0.6 - 0.66) / 0.34) < 1e-12);
  assert.deepEqual(score.unsure, [3]);
  assert.deepEqual(score.setAside, { quoted: [], seen: [10] });
  assert.equal(score.blindOnly?.answered, 9);
  assert.deepEqual([score.blindOnly!.model.both, score.blindOnly!.model.byOther, score.blindOnly!.model.byPerson], [3, 4, 4]);
});

test('answers that copy the model reader give the figures of docs/LABELS.md against the rules', () => {
  const copied: AnswerFile = {
    format: 'what-it-said-blind-check',
    version: 1,
    sample: sampleFingerprint(sample),
    order: 1,
    mode: 'labels',
    started: '2026-12-19T10:00:00.000Z',
    saved: '2026-12-19T11:00:00.000Z',
    answers: sample.passages.map((passage, index) => ({
      position: index + 1,
      key: passageKey(passage.id),
      important: passage.readerImportant,
      labels: passage.reader,
      unsure: false,
      seen: false,
      at: '2026-12-19T10:30:00.000Z',
    })),
  };
  const { score } = scoreAnswers(sample, copied);
  const [important, ...labels] = scores(sample);
  const { rules, model } = score.important;
  assert.deepEqual([rules.both, rules.byOther, rules.byPerson], [important!.both, important!.byRules, important!.byReader]);
  assert.deepEqual([model.both, model.byOther, model.byPerson, model.kappa.kappa], [important!.byReader, important!.byReader, important!.byReader, 1]);
  score.labels!.forEach((line, index) => assert.deepEqual([line.rules.both, line.rules.byOther, line.rules.byPerson], [labels[index]!.both, labels[index]!.byRules, labels[index]!.byReader], line.label));
});

test('the scorer prints the figures, lists the disagreements and writes them down', () => {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-blind-'));
  try {
    writeFileSync(join(dir, 'sample.json'), JSON.stringify(small));
    writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers()));
    const script = join(import.meta.dirname, '..', 'scripts', 'blind-score.ts');
    const printed = execFileSync(process.execPath, [script, join(dir, 'answers.json'), '--sample', join(dir, 'sample.json'), '--out', join(dir, 'out')], { encoding: 'utf8' });
    assert.ok(printed.includes('| The rules | 3 of 5: 60% (23 to 88%) | 3 of 5: 60% (23 to 88%) | 6 of 10 | 0.20 (-0.41 to 0.81) |'), printed);
    assert.ok(printed.includes('| The model reader | 3 of 4: 75% (30 to 95%) | 3 of 5: 60% (23 to 88%) | 7 of 10 | 0.40 (-0.17 to 0.97) |'), printed);
    assert.ok(printed.includes('| Amount | 1 of 1: 100% (21 to 100%) | 1 of 1: 100% (21 to 100%) | 1 of 1: 100% (21 to 100%) | 1 of 1: 100% (21 to 100%) | 1.00 (1.00 to 1.00) |'), printed);
    const listed = (heading: string): number[] =>
      printed.split(heading)[1]!.split('\n## ')[0]!.split('\n').filter((line) => line.startsWith('- ')).map((line) => Number(/^- (\d+)\./.exec(line)![1]));
    assert.deepEqual(listed('## Where the person differs on more than a minor edit'), [2, 3, 6, 9, 10]);
    assert.deepEqual(listed("## Where the person's labels differ from the model reader's"), [2, 3, 6, 9, 10]);
    assert.ok(printed.includes("- 6. added paragraph on /invented-page: ‘Invented sentence number 6.’ Person: no (wording). Model reader: yes (condition), with the note ‘note 6’. Rules: yes (duty or option)."), printed);
    assert.ok(existsSync(join(dir, 'out', 'score.md')));
    assert.equal((JSON.parse(readFileSync(join(dir, 'out', 'score.json'), 'utf8')) as { passages: unknown[] }).passages.length, 10);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a part of the answers is scored as a part, and answers to another sample are refused', () => {
  assert.equal(scoreAnswers(small, answers(4)).score.answered, 4);
  assert.throws(() => scoreAnswers(small, { ...answers(), sample: 'another' }), /belong to the sample another/);
  const unknown = answers();
  unknown.answers[0]!.key = 'ffffffffffff';
  assert.throws(() => scoreAnswers(small, unknown), /belongs to no passage/);
  const twice = answers();
  twice.answers[1]!.key = twice.answers[0]!.key;
  assert.throws(() => scoreAnswers(small, twice), /two answers/);
  const unlabelled = answers();
  unlabelled.answers[0]!.labels = [];
  assert.throws(() => scoreAnswers(small, unlabelled), /labels of/);
  assert.throws(() => scoreAnswers(small, { format: 'something else' }), /not a file of answers/);
});

test('passages that docs/LABELS.md quotes under known mistakes are found', () => {
  const listed = { ...invented(11, ['wording'], false, ['wording']), lead: 'You can:', after: { kind: 'list-item', text: 'apply online' }, diff: [] } as CheckedPassage;
  const heading = { ...invented(12, ['condition'], false, ['wording']), after: { kind: 'heading', text: 'If you’re under 18' }, diff: [] } as CheckedPassage;
  const markdown = [
    '## Known mistakes',
    '',
    "- A sentence that only opens a list: 'You can:' or 'Invented sentence number 4.'",
    "- A heading that names a case: 'If you're under 18'.",
    '',
    'Found in the published record outside the samples:',
    '',
    "- 'Invented sentence number 5.'",
    '',
    '## The files',
    "'Invented sentence number 6.'",
  ].join('\n');
  const found = quotedInLabels([...small.passages, listed, heading], markdown);
  assert.deepEqual([...found].sort(), [small.passages[3]!.id, heading.id].sort());
  assert.equal(quotedInLabels(small.passages, 'No such section').size, 0);
});
