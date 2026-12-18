import assert from 'node:assert/strict';
import { test } from 'node:test';
import { html, join } from '../../src/site/html.ts';
import { belongTogether, renderPassage } from '../../src/site/passage.ts';
import { partsOf, renderWording } from '../../src/site/wording.ts';
import type { BlockChange, TextBlock } from '../../src/types.ts';
import { change, item, paragraph, row, title, version } from './record.ts';

const entry = (blocks: TextBlock[]) => ({ version: version('/example', { seen: '2026-12-10T05:17:00Z', blocks }), address: '', repeats: false });
const render = (before: TextBlock[], after: TextBlock[]): string =>
  renderPassage(change(before, after).blocks, { from: entry(before), to: entry(after) }).markup;

test('templates escape whatever is not markup', () => {
  assert.equal(html`<p title="${'"a" & b'}">${'<script>'}</p>`.markup, '<p title="&quot;a&quot; &amp; b">&lt;script&gt;</p>');
  assert.equal(html`${html`<b>kept</b>`}${[1, null, false, undefined]}`.markup, '<b>kept</b>1');
  assert.equal(join(['<', html`<i>x</i>`], ', ').markup, '&lt;, <i>x</i>');
});

test('an edit is marked for the eye and named for screen readers', () => {
  const markup = render([paragraph('You should apply by post.')], [paragraph('You must apply by post.')]);
  assert.match(markup, /\[removed: <\/span><del>should<\/del><span class="hidden">\]/);
  assert.match(markup, /\[added: <\/span><ins>must<\/ins><span class="hidden">\]/);
});

test('words of GOV.UK cannot become markup', () => {
  const markup = render([paragraph('Use form A.')], [paragraph('Use <img src=x onerror=alert(1)> form A.')]);
  assert.ok(!markup.includes('<img'));
  assert.match(markup, /&lt;img/);
});

test('rows of one table share the headings that the table has on the page', () => {
  const table = (first: string, second: string): TextBlock[] => [row('Part', 'Weekly rate'), row('Daily living', first), row('Mobility', second)];
  const [before, after] = [table('£73.90', '£29.20'), table('£76.70', '£30.30')];
  const { blocks } = change(before, after);
  assert.ok(belongTogether(blocks[0]!, blocks[1]!, { from: entry(before), to: entry(after) }));
  const markup = render(before, after);
  assert.equal(markup.match(/<table>/g)?.length, 1);
  assert.equal(markup.match(/<th scope="col">/g)?.length, 2);
  assert.equal(markup.match(/<th scope="row">/g)?.length, 2);
});

test('a new table is shown with its own heading row', () => {
  const before = [paragraph('Opening times follow.')];
  const after = [...before, row('Date', 'Opening times'), row('Monday 21 December 2026', 'Open 8am to 6pm'), row('Friday 25 December 2026', 'Closed')];
  const { blocks } = change(before, after);
  assert.ok(belongTogether(blocks[0]!, blocks[1]!, { from: entry(before), to: entry(after) }));
  const markup = render(before, after);
  assert.equal(markup.match(/<table>/g)?.length, 1);
  assert.match(markup, /<th scope="col">.*<ins>Opening times<\/ins>/);
  assert.equal(markup.match(/Opening times/g)?.length, 1);
});

test('rows of different tables stay apart', () => {
  const tables = (rate: string, fee: string): TextBlock[] => [row('Part', 'Weekly rate'), row('Daily living', rate), paragraph('Fees follow.'), row('Form', 'Fee', 'Time'), row('Appeal', fee, '2 weeks')];
  const [before, after] = [tables('£73.90', '£10'), tables('£76.70', '£12')];
  const { blocks } = change(before, after);
  assert.ok(!belongTogether(blocks[0]!, blocks[1]!, { from: entry(before), to: entry(after) }));
});

test('a changed address of a link is written out, because the words do not show it', () => {
  const linked = (href: string): TextBlock => ({ ...paragraph('Apply online.'), links: [{ text: 'Apply online', href }] });
  const markup = render([linked('/apply')], [linked('https://example.org/apply')]);
  assert.match(markup, /example\.org\/apply/);
});

test('a full wording keeps parts, headings, lists, tables and links', () => {
  const blocks: TextBlock[] = [
    { kind: 'part', text: 'Overview', level: 1 },
    { ...paragraph('Read the guidance first.'), links: [{ text: 'guidance', href: '/guidance/example' }] },
    title('Who can apply'), item('people over 65'), item('carers'),
    { kind: 'part', text: 'Rates', level: 1 }, row('Part', 'Rate'), row('Standard', '£10'), { kind: 'callout', text: 'Call for help.' },
  ];
  assert.deepEqual(partsOf(blocks).map((part) => part.title), ['Overview', 'Rates']);
  const { markup } = renderWording(blocks, 'Example guide');
  assert.match(markup, /<ul>\s*<li>people over 65<\/li>\s*<li>carers<\/li>\s*<\/ul>/);
  assert.match(markup, /<a href="https:\/\/www\.gov\.uk\/guidance\/example">guidance<\/a>/);
  assert.match(markup, /<th scope="col">Rate<\/th>/);
  const levels = [...markup.matchAll(/<h(\d)/g)].map((match) => Number(match[1]));
  assert.deepEqual(levels, [2, 3, 2], 'headings go down one level at a time below the title of the page');
});

test('a link that is no web address is not made clickable', () => {
  const { markup } = renderWording([{ ...paragraph('Read this.'), links: [{ text: 'this', href: 'javascript:alert(1)' }] }], 'Example');
  assert.ok(!markup.includes('javascript:'));
});

test('a passage that moved names both places, once for each group', () => {
  const moved = (more: Partial<BlockChange>): string =>
    renderPassage([{ op: 'moved', context: ['Who cannot apply'], before: item('students'), after: item('students'), diff: [{ op: 'same', text: 'students' }], labels: ['negation'], ...more }]).markup;
  assert.match(moved({ contextBefore: ['Who can apply'] }), /Moved from ‘Who can apply’ to ‘Who cannot apply’\./);
  assert.match(moved({ contextBefore: ['Who cannot apply'], leadBefore: 'You can claim if:', lead: 'You cannot claim if:' }), /Moved from ‘You can claim if’ to ‘You cannot claim if’\./);
  assert.match(moved({ contextBefore: ['Who cannot apply'], along: 2 }), /Moved to another place under ‘Who cannot apply’, together with two passages below it\./);
});

test('words that still stand elsewhere on the page are not left to look as if they were gone', () => {
  const gone: BlockChange = { op: 'removed', context: [], before: item('Citizens Advice'), diff: [{ op: 'removed', text: 'Citizens Advice' }], labels: ['wording'], elsewhere: true };
  assert.match(renderPassage([gone]).markup, /The same words still stand elsewhere on the page\./);
});

test('a link text that is itself a quotation gets no second pair of marks', () => {
  const text = 'Read the ‘Application form for students’ first.';
  const link = (href: string): TextBlock => ({ ...paragraph(text), links: [{ text: '‘Application form for students’', href }] });
  const markup = render([link('/old-form')], [link('/new-form')]);
  assert.match(markup, /The link on ‘Application form for students’ led to/);
  assert.doesNotMatch(markup, /‘‘/);
});
