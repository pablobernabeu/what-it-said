import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffWords, similarity, tokenise } from '../src/words.ts';

const words = (text: string): string[] => tokenise(text).filter((token) => token.trim() !== '');

test('units that are read at once stay whole', () => {
  assert.deepEqual(words('Pay £1,234.56 by 6 April 2026 (20% or £1.5 million).'), [
    'Pay', '£1,234.56', 'by', '6 April 2026', '(', '20%', 'or', '£1.5 million', ')', '.',
  ]);
  assert.deepEqual(words('Call 01632 960 222, 9am to 5:30pm, or email help.desk@example.org.'), [
    'Call', '01632 960 222', ',', '9am', 'to', '5:30pm', ',', 'or', 'email', 'help.desk@example.org', '.',
  ]);
  assert.deepEqual(words('See www.gov.uk/pip. You’re 18-year-old'), ['See', 'www.gov.uk/pip', '.', 'You’re', '18-year-old']);
});

test('an amount keeps the comma that follows it outside', () => {
  assert.deepEqual(words('£200, or £12,570'), ['£200', ',', 'or', '£12,570']);
});

test('the pieces of a comparison spell both texts', () => {
  const pairs: [string, string][] = [
    ['You must apply within 28 days.', 'You should apply within 1 month of the decision.'],
    ['a b c', 'c b a'],
    ['', 'new text'],
    ['The rate is £230.25 a week', 'The rate is £241.30 a week'],
  ];
  for (const [before, after] of pairs) {
    const pieces = diffWords(before, after);
    const join = (skip: string): string => pieces.filter((piece) => piece.op !== skip).map((piece) => piece.text).join('');
    assert.equal(join('added'), before);
    assert.equal(join('removed'), after);
  }
});

test('a changed amount is one removal and one addition', () => {
  assert.deepEqual(diffWords('The rate is £230.25 a week', 'The rate is £241.30 a week'), [
    { op: 'same', text: 'The rate is ' },
    { op: 'removed', text: '£230.25' },
    { op: 'added', text: '£241.30' },
    { op: 'same', text: ' a week' },
  ]);
});

test('small words left between two rewritten phrases join the edit', () => {
  const pieces = diffWords('Send the completed paper form to us', 'Upload your signed application form to us');
  assert.equal(pieces.filter((piece) => piece.op === 'same').length, 1);
});

test('a lone obligation word stays visible as its own edit', () => {
  const pieces = diffWords('You must tell HMRC if your income changes', 'You should tell HMRC if your income changes');
  assert.deepEqual(pieces.slice(1, 3), [{ op: 'removed', text: 'must' }, { op: 'added', text: 'should' }]);
});

test('likeness ignores which figures are used', () => {
  assert.equal(similarity('£72.65 a week', '£73.90 a week'), 1);
  assert.ok(similarity('You can get help with rent', 'Apply for a passport online') < 0.2);
});

test('a tax year changes as a whole', () => {
  assert.deepEqual(diffWords('the 2025 to 2026 tax year', 'the 2026 to 2027 tax year').slice(1, 3), [
    { op: 'removed', text: '2025 to 2026' },
    { op: 'added', text: '2026 to 2027' },
  ]);
});

test('an edit stays within its table cell', () => {
  const pieces = diffWords('Type of payment or recovery | £187.18 | None', 'Type of payment | £194.32 | Some');
  assert.equal(pieces.filter((piece) => piece.op === 'same' && piece.text.includes('|')).length, 2);
});
