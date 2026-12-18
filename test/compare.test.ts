import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashBlocks } from '../src/blocks.ts';
import { compareBlocks } from '../src/compare.ts';
import type { TextBlock, TextBlockKind } from '../src/types.ts';

/** Blocks from short notation: '# Part', '## Heading', '- item', 'a | b' and plain paragraphs. */
const page = (...lines: string[]): TextBlock[] =>
  lines.map((line): TextBlock => {
    if (line.startsWith('## ')) return { kind: 'heading', level: 2, text: line.slice(3) };
    if (line.startsWith('# ')) return { kind: 'part', text: line.slice(2) };
    const kind: TextBlockKind = line.startsWith('- ') ? 'list-item' : line.includes(' | ') ? 'table-row' : 'paragraph';
    return { kind, text: line.replace(/^- /, '') };
  });

const summary = (before: TextBlock[], after: TextBlock[]): string[] =>
  compareBlocks(before, after).map((change) => `${change.op}: ${change.before?.text ?? ''} > ${change.after?.text ?? ''}`);

test('an edited sentence is one change under its part and heading', () => {
  const before = page('# Rates', '## Weekly rate', 'You get £230.25 a week.', 'You are paid every 4 weeks.');
  const after = page('# Rates', '## Weekly rate', 'You get £241.30 a week.', 'You are paid every 4 weeks.');
  const [change, ...others] = compareBlocks(before, after);
  assert.equal(others.length, 0);
  assert.equal(change?.op, 'changed');
  assert.deepEqual(change?.context, ['Rates', 'Weekly rate']);
  assert.ok(change && change.labels.length > 0);
});

test('a changed heading is not given as its own context', () => {
  const [change] = compareBlocks(page('# Rates', '## If you are 18'), page('# Rates', '## If you are 18 or over'));
  assert.deepEqual(change?.context, ['Rates']);
});

/** Where a passage moved from and to, and what that means. */
const moves = (before: TextBlock[], after: TextBlock[]): unknown[] =>
  compareBlocks(before, after)
    .filter((change) => change.op === 'moved')
    .map(({ after: block, leadBefore, lead, contextBefore, context, along, labels }) => [
      block?.text, leadBefore ?? contextBefore?.join(' > ') ?? '', lead ?? context.join(' > '), ...(along ? [along] : []), labels.join(),
    ]);

test('a passage that only changed its place in a list or a section is one minor move', () => {
  const first = 'You must tell the council if your income changes.';
  const second = 'You can apply by post, by phone or on the website.';
  const before = page('# How', first, second, 'You need:', '- a form', '- a letter', '- a stamp');
  const after = page('# How', second, first, 'You need:', '- a letter', '- a stamp', '- a form');
  assert.deepEqual(moves(before, after), [[first, 'How', 'How', 'wording'], ['a form', 'You need:', 'You need:', 'wording']]);
  assert.equal(compareBlocks(before, after).length, 2);
});

test('an item that goes from ‘You can’ to ‘You cannot’ is a change of meaning', () => {
  const before = page('# Eligibility', 'You can claim if:', '- you are a student', '- you have a job', 'You cannot claim if:', '- you live abroad');
  const after = page('# Eligibility', 'You can claim if:', '- you have a job', 'You cannot claim if:', '- you are a student', '- you live abroad');
  assert.deepEqual(moves(before, after), [['you are a student', 'You can claim if:', 'You cannot claim if:', 'obligation,negation']]);
  assert.deepEqual(summary(before, after), ['moved: you are a student > you are a student']);
});

test('items that cross a heading have moved, and the heading has not', () => {
  const items = ['- people who moved to the UK to work or to study', '- people over 60', '- people with a visa'];
  const before = page('# Who can apply', '- British citizens', ...items, '# Who cannot apply', '- prisoners');
  const after = page('# Who can apply', '- British citizens', '# Who cannot apply', ...items, '- prisoners');
  assert.deepEqual(moves(before, after), items.map((item) => [item.slice(2), 'Who can apply', 'Who cannot apply', 'obligation,negation']));
  assert.equal(compareBlocks(before, after).length, 3);
});

test('items below a new line ‘You cannot claim if:’ are listed although they kept their place', () => {
  const before = page('You can claim if:', '- you are a student', '- you live abroad');
  const after = page('You can claim if:', '- you are a student', 'You cannot claim if:', '- you live abroad');
  assert.deepEqual(summary(before, after), ['added:  > You cannot claim if:', 'moved: you live abroad > you live abroad']);
  const edited = page('You can only claim if:', '- you are a student', '- you live abroad');
  assert.deepEqual(summary(before, edited), ['changed: You can claim if: > You can only claim if:'], 'an edited line speaks for itself');
});

test('a short passage that still stands elsewhere on the page is neither lost nor new', () => {
  const before = page('# Help', 'You can get advice from:', '- Citizens Advice', '- AdviceNow', '# Costs', 'It is free.');
  const after = page('# Help', 'You can get advice from:', '- AdviceNow', '# Costs', 'It is free.', '# Other help', 'Contact:', '- Citizens Advice');
  assert.deepEqual(moves(before, after), [['Citizens Advice', 'You can get advice from:', 'Contact:', 'wording']]);

  const twice = compareBlocks(page('# A', 'Closed on bank holidays', '# B', 'Text.'), page('# A', 'Closed on bank holidays', '# B', 'Closed on bank holidays', 'Text.'));
  assert.deepEqual(twice.map(({ op, elsewhere }) => [op, elsewhere]), [['added', true]]);
});

test('a section that moved as a whole is one move', () => {
  const section = ['## If you are late', 'You get a letter.', 'It tells you:', '- how much to pay', '- when to pay'];
  const rest = ['## Pay online', 'Use the service.', 'You need a card.', '## Pay by post', 'Send a cheque.', 'Use the right address.', '- and a stamp'];
  assert.deepEqual(moves(page('# Pay', ...section, ...rest), page('# Pay', ...rest, ...section)), [['If you are late', 'Pay', 'Pay', 4, 'wording']]);
});

test('a passage that was moved and edited is one change', () => {
  const before = page('# A', 'You must report a change within 28 days or you may have to pay a penalty.', '# B', 'Other text here.');
  const after = page('# A', '# B', 'Other text here.', 'You must report a change within 14 days or you may have to pay a penalty.');
  const changes = compareBlocks(before, after);
  assert.equal(changes.length, 1);
  assert.equal(changes[0]?.op, 'changed');
  assert.deepEqual(changes[0]?.context, ['B']);
});

test('splitting a paragraph is no change', () => {
  assert.deepEqual(summary(page('One sentence. Another one.', 'End.'), page('One sentence.', 'Another one.', 'End.')), []);
});

test('table rows are matched by their first cell', () => {
  const before = page('Age | Rate', '21 and over | £12.21', '18 to 20 | £10.00', 'Apprentice | £7.55');
  const after = page('Age | Rate', '21 and over | £12.71', '18 to 20 | £10.85', 'Under 18 | £8.00', 'Apprentice | £8.00');
  assert.deepEqual(summary(before, after), [
    'changed: 21 and over | £12.21 > 21 and over | £12.71',
    'changed: 18 to 20 | £10.00 > 18 to 20 | £10.85',
    'added:  > Under 18 | £8.00',
    'changed: Apprentice | £7.55 > Apprentice | £8.00',
  ]);
});

test('a sentence that gets a paragraph of its own beside a new passage has not changed', () => {
  const before = page('You pay interest from the first day. The terms can change.', 'End.');
  const after = page('You pay interest from the first day.', 'Loans do not affect your credit score.', 'The terms can change.', 'End.');
  assert.deepEqual(summary(before, after), ['added:  > Loans do not affect your credit score.']);
  assert.deepEqual(summary(after, before), ['removed: Loans do not affect your credit score. > ']);
});

test('a split paragraph shows only the sentence that was edited, with its own links', () => {
  const links = [{ text: 'email', href: '/email' }, { text: 'number', href: '/number' }];
  const before: TextBlock[] = [{ kind: 'paragraph', text: 'You get an email within a day. It holds your number.', links }];
  const after: TextBlock[] = [
    { kind: 'paragraph', text: 'You get an email within 3 days.', links: [links[0]!] },
    { kind: 'paragraph', text: 'It holds your number.', links: [links[1]!] },
  ];
  const [change, ...others] = compareBlocks(before, after);
  assert.equal(others.length, 0);
  assert.deepEqual(change?.before, { kind: 'paragraph', text: 'You get an email within a day.', links: [links[0]] });
});

test('table rows for different years are different rows', () => {
  const before = page('Period | 21 and over | Under 18', 'April 2024 | £11.44 | £6.40', 'April 2018 to March 2019 | £7.83 | £4.20');
  const after = page('Period | 21 and over | Under 18', 'April 2025 to March 2026 | £12.21 | £7.55', 'April 2024 to March 2025 | £11.44 | £6.40');
  assert.deepEqual(summary(before, after), [
    'added:  > April 2025 to March 2026 | £12.21 | £7.55',
    'changed: April 2024 | £11.44 | £6.40 > April 2024 to March 2025 | £11.44 | £6.40',
    'removed: April 2018 to March 2019 | £7.83 | £4.20 > ',
  ]);
});

test('a list that becomes a table is a removal and an addition', () => {
  const before = page('- £12.21 (aged 21 and over)', '- £10 (aged 18 to 20)');
  const after = page('Period | 21 and over | 18 to 20', 'April 2025 | £12.21 | £10');
  assert.deepEqual(compareBlocks(before, after).map((change) => change.op), ['removed', 'removed', 'added', 'added']);
});

test('unrelated texts in the same place are a removal and an addition', () => {
  const ops = (before: string, after: string): string[] => compareBlocks(page('A', before, 'B'), page('A', after, 'B')).map((change) => change.op);
  assert.deepEqual(ops('Call the helpline today.', 'Read about tax credits.'), ['removed', 'added']);
  // Sentences about the same thing share most of their short words, and still no amount gave way to another here.
  assert.deepEqual(ops('You’ll pay back 1% of your Child Benefit for every £100 you earn over the threshold.', 'If you earn over £80,000 you’ll pay it all back.'), ['removed', 'added']);
  assert.deepEqual(
    ops(
      'If your profits are £7,105 or more, your Class 2 contributions are treated as having been paid to protect your National Insurance record.',
      'If your profits are more than £12,570 a year, you pay Class 4 National Insurance contributions.',
    ),
    ['removed', 'added'],
  );
  assert.deepEqual(ops('You can claim for 45p a mile for the first 10,000 miles.', 'You can claim 55p a mile for the first 10,000 miles.'), ['changed']);
});

test('a new title is listed once when the only part of the guide repeats it', () => {
  const titled = (title: string): TextBlock[] => [{ kind: 'heading', level: 1, text: title }, ...page(`# ${title}`, 'Text.')];
  assert.deepEqual(summary(titled('Childcare costs'), titled('Help with childcare costs')), ['changed: Childcare costs > Help with childcare costs']);
});

test('a link that leads elsewhere is a change although the words are the same', () => {
  const link = (href: string): TextBlock[] => [{ kind: 'paragraph', text: 'Apply online', links: [{ text: 'Apply online', href }] }];
  assert.notEqual(hashBlocks(link('/a')), hashBlocks(link('/b')));
  const [change] = compareBlocks(link('/a'), link('/b'));
  assert.equal(change?.op, 'changed');
  assert.deepEqual(change?.diff, [{ op: 'same', text: 'Apply online' }]);
});

test('a paragraph that becomes a callout has not changed', () => {
  const callout: TextBlock[] = [{ kind: 'callout', text: 'This guide is also available in Welsh.' }];
  assert.equal(hashBlocks(callout), hashBlocks(page('This guide is also available in Welsh.')));
});
