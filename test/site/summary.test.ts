/** The examples follow changes of the record in which a summary had once been untrue or had led with a trifle. */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountOf, briefTitle, plainSummary } from '../../src/site/summary.ts';
import type { Account } from '../../src/site/summary.ts';
import { shorten } from '../../src/site/words.ts';
import type { BlockChange, TextBlock } from '../../src/types.ts';
import { change, item, paragraph, row, title } from './record.ts';

const account = (before: TextBlock[], after: TextBlock[]): Account => accountOf(change(before, after), { from: before, to: after });
const summary = (before: TextBlock[], after: TextBlock[]): string => plainSummary(change(before, after), account(before, after));
const leading = (before: TextBlock[], after: TextBlock[]): string => account(before, after).leads[0]!.change.diff.map(({ text }) => text).join('');
const adviser = [paragraph('Your adviser organises the visit.'), paragraph('Your advisor organises the visit.')] as const;

const cases: [name: string, before: TextBlock[], after: TextBlock[], expected: string][] = [
  ['an amount', [paragraph('The fee is £1,016 for each person.')], [paragraph('The fee is £1,042 for each person.')], 'The fee is [removed: £1,016] [added: £1,042] for each person.'],
  ['a duty under its heading', [title('Records'), paragraph('You should keep your records.')], [title('Records'), paragraph('You must keep your records.')], 'Records: You [removed: should] [added: must] keep your records.'],
  ['a new list item', [title('Who can apply'), item('people over 65')], [title('Who can apply'), item('people over 65'), item('full-time carers')], 'Who can apply: [added: full-time carers]'],
];
for (const [name, before, after, expected] of cases) {
  test(`the summary quotes ${name} with its edits`, () => assert.equal(summary(before, after), expected));
}

test('only the changed sentence of a paragraph is quoted', () => {
  const rest = 'Keep your receipts for six years. Ask the council if you are unsure.';
  assert.equal(
    summary([paragraph(`${rest} Tell us within 28 days of the decision.`)], [paragraph(`${rest} Tell us within 14 days of the decision.`)]),
    'Tell us within [removed: 28] [added: 14] days of the decision.',
  );
});

test('the passage with the most at stake leads, and the others are counted', () => {
  const before = [title('Fees'), paragraph('Read more on our pages about forms.'), paragraph('The fee is £10.'), adviser[0], item('letters'), item('cards')];
  const after = [title('Fees'), paragraph('Read more on our website about forms.'), paragraph('The fee is £12.'), adviser[1], item('letter'), item('card')];
  const found = account(before, after);
  assert.equal(found.leads[0]!.change.after!.text, 'The fee is £12.');
  assert.equal(found.leads.length + found.others, change(before, after).blocks.length);
  assert.match(summary(before, after), /^Fees: The fee is .* \/ and \d other passages$/);
});

const leads: [name: string, before: TextBlock[], after: TextBlock[], expected: RegExp][] = [
  [
    'a new duty of landlords, before advice on who the landlord is',
    [title('Your rights'), paragraph('You have the right to live in a property that’s safe.')],
    [title('Your rights'), paragraph('You have the right to live in a property that’s safe.'), item('know who your landlord is'), title('Your landlord’s safety responsibilities'), paragraph('If your landlord rents out property in England, they’ll need to register themselves and their rental property.')],
    /need to register themselves/,
  ],
  [
    'the first day of a right, before a comma',
    [title('Leave'), paragraph('When you take time off because your partner’s having a baby you might be eligible for leave.')],
    [title('Leave'), paragraph('When you take time off because your partner’s having a baby, you might be eligible for leave.'), paragraph('You’re eligible for Paternity Leave from the first day of employment.')],
    /from the first day of employment/,
  ],
  [
    'the last and not the first arrival',
    [title('Eligibility'), paragraph('Check your documents.'), item('the date your child first arrived in the UK after 31 December 2020')],
    [title('Eligibility'), paragraph('Check all your documents.'), item('the date your child last arrived in the UK after 31 December 2020')],
    /your child first\s*last arrived/,
  ],
  [
    'a signed declaration that is needed now',
    [title('Reporting losses'), paragraph('You can write to HMRC. Claim for your loss by including it on your return.')],
    [title('Reporting losses'), paragraph('You can write to HM Revenue and Customs. Claim for your loss by including it on your return.'), paragraph('If you write to HMRC, include a signed declaration confirming the information you have sent is correct.')],
    /signed declaration/,
  ],
];
for (const [name, before, after, expected] of leads) {
  test(`the summary leads with ${name}`, () => assert.match(leading(before, after), expected));
}

test('the same edit in many rows is told once, with their number', () => {
  const rows = (answer: string): TextBlock[] => [row('Visa', 'Faster'), ...['Student', 'Graduate', 'Family', 'Visitor'].map((name) => row(`${name} visa`, answer))];
  const { leads: found, others } = account(rows('No'), rows('Yes'));
  assert.deepEqual([found.length, found[0]!.times, others], [1, 4, 0]);
  assert.match(summary(rows('No'), rows('Yes')), /^4 passages, Student visa \| \[removed: No\] \[added: Yes\]$/);
});

test('a deadline that was removed in one place and still stands in another is not left to look as if it were lifted', () => {
  const still = paragraph('Register by 5 October if you have never sent a tax return before.');
  const { leads: [lead] } = account([title('Deadlines'), paragraph('Tell HMRC by 5 October that you need to complete a tax return.'), title('New to this'), still], [title('Deadlines'), title('New to this'), still]);
  assert.equal(lead!.change.op, 'removed');
  assert.ok(lead!.stillGiven.some((text) => /5 October/.test(text)), lead!.stillGiven.join());
});

test('a sentence that stands elsewhere on the page gives way to one that is new, and carries a note when it is quoted', () => {
  const known = 'The notice must still have been valid at 11:59pm on 30 April 2026.';
  const block = (op: 'added' | 'removed', text: string): BlockChange => ({ op, context: [], diff: [{ op, text }], labels: ['date', 'obligation'], [op === 'added' ? 'after' : 'before']: paragraph(text) });
  const example = { ...change([paragraph('One.')], [paragraph('Two.')]), blocks: [block('removed', known), block('added', 'You must give your tenant 2 months’ notice.')] };
  const texts = { from: [paragraph(known)], to: [paragraph(`Check the date. ${known}`), paragraph('You must give your tenant 2 months’ notice.')] };
  const { leads: found } = accountOf(example, texts);
  assert.match(found[0]!.change.after!.text, /2 months/);
  assert.equal(found.find(({ change: { op } }) => op === 'removed')?.elsewhere, 'same');
});

test('a new year in a sentence weighs less than a new amount', () => {
  const before = [paragraph('These rates are for the tax year 2025 to 2026.'), paragraph('The allowance is £3,000.')];
  const after = [paragraph('These rates are for the tax year 2026 to 2027.'), paragraph('The allowance is £3,500.')];
  assert.match(leading(before, after), /allowance/);
});

test('a passage that only moved is neither quoted nor counted, unless its new place turns its sense', () => {
  const moved = (more: Partial<BlockChange>): BlockChange => ({ op: 'moved', context: ['Who can apply'], contextBefore: ['Overview'], before: item('students'), after: item('students'), diff: [{ op: 'same', text: 'students' }], labels: [], ...more });
  const example = (block: BlockChange) => accountOf({ ...change([paragraph('One.')], [paragraph('The fee is £2.')]), blocks: [block, ...change([paragraph('It costs £1.')], [paragraph('It costs £2.')]).blocks] });
  assert.deepEqual([example(moved({})).leads.length, example(moved({})).others], [1, 0]);
  const turned = example(moved({ context: ['Who cannot apply'], contextBefore: ['Who can apply'], labels: ['negation'] }));
  assert.equal(turned.leads.length, 2);
});

test('events of a whole page have a line of their own', () => {
  const any = (more: object): string => plainSummary(change([paragraph('One.')], [paragraph('Two.')], more), { leads: [], others: 0 });
  assert.equal(any({ kind: 'withdrawn' }), 'GOV.UK withdrew the page.');
  assert.equal(any({ kind: 'redirected', redirectedTo: '/new-place' }), 'The address now leads to /new-place.');
  assert.equal(any({ kind: 'removed' }), 'The page was removed from GOV.UK.');
  assert.equal(any({ kind: 'restored' }), 'The page is back on GOV.UK.');
});

test('a shortened text ends at a word and keeps to its length', () => {
  const text = 'The scheme has now ended and will open again next winter.';
  for (let length = 12; length < text.length; length += 1) {
    const short = shorten(text, length);
    assert.ok(short.length <= length, short);
    assert.match(short, /^(?:\w+ )*\w+…$/);
    assert.ok(text.startsWith(short.slice(0, -1)));
  }
  assert.equal(shorten(text, text.length), text);
});

test('what ends, a new duty and a rise of a fee stand above a rebuilt table and a figure of an example', () => {
  const closed = paragraph('The scheme has closed. It will reopen in October 2026.');
  assert.match(leading([paragraph('You must contact them before 28 February 2026.')], [closed]), /has closed/);
  const header = (year: string): TextBlock => row('Vehicle', `Flat rate for the ${year} tax year`);
  assert.match(leading([title('Rates'), row('Cars', '45p', '25p')], [title('Rates'), header('2026 to 2027'), row('Cars', '55p', '45p')]), /^Cars/);
  const example = (pay: string): TextBlock[] => [title('Example'), paragraph(`She’s paid £${pay} for the first 6 weeks.`)];
  const until = (words: string): TextBlock[] => [title('What you must do'), paragraph(`You must stay with the same employer until ${words}you start your leave.`)];
  assert.match(leading([...example('180'), ...until('')], [...example('270'), ...until('at least the week before ')]), /same employer/);
});

test('titles for feeds say what became of what, within 119 characters', () => {
  const of = (before: TextBlock[], after: TextBlock[], name = 'Student visa', period = ''): string => briefTitle(name, change(before, after), account(before, after), period);
  assert.equal(of([paragraph('You’ll need £1,529 per month.')], [paragraph('You’ll need £1,570 per month.')]), 'Student visa: ‘You’ll need £1,529 per month’ became ‘You’ll need £1,570 per month’');
  assert.equal(of([title('One', 2)], [title('One', 2), title('Claim by phone', 2), paragraph('You must call us within 14 days.')]), 'Student visa: New section: ‘Claim by phone’');
  const long = `You must ${'tell the office about each change of your circumstances '.repeat(8)}`;
  const name = 'Indefinite leave to remain (permission to stay as a refugee, or with humanitarian protection) for you and your family';
  for (const period of ['', 'Oct 2025 to Nov 2026']) {
    const made = of([paragraph('Read this.')], [paragraph('Read this.'), paragraph(long)], name, period);
    assert.ok(made.length <= 119, `${made.length}: ${made}`);
    assert.ok(made.startsWith(period));
  }
});

test('a passage that only moved stays out of the account', () => {
  const before = [title('Fees'), paragraph('The fee is £10.'), paragraph('Pay online.'), title('Help'), paragraph('Call us.')];
  const after = [title('Help'), paragraph('Call us.'), title('Fees'), paragraph('The fee is £10.'), paragraph('Pay online.'), paragraph('Keep your receipt.')];
  const moved = change(before, after).blocks.filter((block) => block.op === 'moved');
  assert.deepEqual(moved.map(({ along, labels }) => [along, labels]), [[1, ['wording']]]);
  assert.equal(summary(before, after), 'Fees: [added: Keep your receipt.]');
  assert.equal(account(before, after).others, 0);
});

test('a passage that moved under a heading that denies it counts, and leads', () => {
  const before = [title('Who can apply'), item('people over 65'), item('students'), title('Who cannot apply'), item('people in prison')];
  const after = [title('Who can apply'), item('people over 65'), title('Who cannot apply'), item('people in prison'), item('students')];
  assert.equal(change(before, after).important, true);
  assert.equal(summary(before, after), 'Who cannot apply: [moved: students]');
});
