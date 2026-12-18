import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HtmlError, decodeEntities, htmlToBlocks, normaliseHref } from '../src/html.ts';

const lines = (html: string): string[] =>
  htmlToBlocks(html).map((block) => `${block.kind}${block.level ? block.level : ''}: ${block.text}`);

test('headings, paragraphs and lists become blocks in reading order', () => {
  assert.deepEqual(lines('<h2 id="x">Rates</h2>\n<p>You  get\n £5.</p><ul><li>one</li><li><p>two</p></li></ul>'), [
    'heading2: Rates', 'paragraph: You get £5.', 'list-item: one', 'list-item: two',
  ]);
});

test('entities are decoded and unknown ones are left as they are', () => {
  assert.equal(decodeEntities('&pound;5 &amp; &#8217;s &#x2013; &nbsp;&madeup;'), '£5 & ’s –  &madeup;');
  assert.deepEqual(lines('<p>R&amp;D&nbsp;&lt;5%</p>'), ['paragraph: R&D <5%']);
});

test('nested lists give one block per item', () => {
  assert.deepEqual(lines('<ul><li>either:<ul><li>A</li><li>B</li></ul> and more</li><li>C</li></ul>'), [
    'list-item: either:', 'list-item: A', 'list-item: B', 'paragraph: and more', 'list-item: C',
  ]);
});

test('end tags that HTML allows to be left out are supplied', () => {
  assert.deepEqual(lines('<ul><li>A<li>B</ul><p>C<p>D<table><tr><th>E<td>F<tr><td>G<td>H</table>'), [
    'list-item: A', 'list-item: B', 'paragraph: C', 'paragraph: D', 'table-row: E | F', 'table-row: G | H',
  ]);
});

test('a table row is one block and keeps its empty cells', () => {
  const html = '<table><caption>Fees</caption><thead><tr><th scope="col">Value<br>of claim</th><th>Fee</th></tr></thead>' +
    '<tbody><tr><td>Up to £300</td><td></td></tr><tr><td><p>More</p><p>than that</p></td><td><a href="/fee">£35</a></td></tr></tbody></table>';
  assert.deepEqual(lines(html), [
    'paragraph: Fees', 'table-row: Value of claim | Fee', 'table-row: Up to £300 | ', 'table-row: More than that | £35',
  ]);
  assert.deepEqual(htmlToBlocks(html).at(-1)?.links, [{ text: '£35', href: '/fee' }]);
});

test('callouts and contacts are marked, with one block per line', () => {
  assert.deepEqual(lines('<div role="note" class="application-notice info-notice"><p>Take <strong>care</strong>.</p></div>'), [
    'callout: Take care.',
  ]);
  assert.deepEqual(lines('<div class="contact"><p>PIP claims<br>Telephone: 01632 960 222 <br>\nMonday to Friday</p></div>'), [
    'callout: PIP claims', 'callout: Telephone: 01632 960 222', 'callout: Monday to Friday',
  ]);
});

test('abbreviations keep their visible form only', () => {
  assert.deepEqual(lines('<p>Pay <abbr title="HM Revenue and Customs">HMRC</abbr>.</p>'), ['paragraph: Pay HMRC.']);
});

test('footnote markers are dropped and footnotes are kept', () => {
  const html = '<p>You must pay.<sup id="fnref:1"><a href="#fn:1" class="footnote" role="doc-noteref">[footnote 1]</a></sup></p>' +
    '<div class="footnotes"><ol><li id="fn:1"><p>Except in May. <a href="#fnref:1" class="reversefootnote">↩</a></p></li></ol></div>';
  assert.deepEqual(lines(html), ['paragraph: You must pay.', 'list-item: Except in May.']);
});

test('text for screen readers and hidden controls is not visible text', () => {
  const html = '<p>Apply <span class="govuk-visually-hidden">for this</span> now</p>' +
    '<a class="gem-c-skip-link" href="#t">Skip past table 1</a><button>Print</button><script>var a = "<p>no</p>";</script><p hidden>no</p>';
  assert.deepEqual(lines(html), ['paragraph: Apply now']);
});

test('links keep their text and address in one form', () => {
  const [block] = htmlToBlocks('<p>See <a href="https://www.gov.uk/pip"><abbr>PIP</abbr>  rates</a>, <a href="#top">top</a> and <a href=" https://x.org/?a=1&amp;b=2 ">x</a>.</p>');
  assert.equal(block?.text, 'See PIP rates, top and x.');
  assert.deepEqual(block?.links, [{ text: 'PIP rates', href: '/pip' }, { text: 'x', href: 'https://x.org/?a=1&b=2' }]);
  assert.equal(normaliseHref('https://www.gov.uk'), '/');
  assert.equal(normaliseHref('https://www.gov.ukraine.example'), 'https://www.gov.ukraine.example');
});

test('ids, classes and invisible characters make no difference', () => {
  assert.deepEqual(htmlToBlocks('<h2 id="a" class="b">Ra­tes​</h2>'), htmlToBlocks('<h2 id="c">Rates</h2>'));
});

test('a file that was cut short is refused', () => {
  assert.throws(() => htmlToBlocks('<p>You must <a href="/x'), HtmlError);
  assert.throws(() => htmlToBlocks('<p>Text</p><!-- note'), HtmlError);
});

test('a lone less-than sign is text', () => {
  assert.deepEqual(lines('<p>income < £5 and > £2</p>'), ['paragraph: income < £5 and > £2']);
});
