import { dateShown } from '../../document-types.ts';
import { longDate } from '../dates.ts';
import { html, nothing } from '../html.ts';
import type { Html } from '../html.ts';
import { scores, share } from '../label-check.ts';
import type { LabelSample } from '../label-check.ts';
import { linker, renderPage } from '../layout.ts';
import type { Frame, Link, PageMeta } from '../layout.ts';
import { isArchived } from '../record.ts';
import type { SiteRecord } from '../record.ts';
import type { ChangeLabel, Source } from '../../types.ts';
import { capital, count, countInWords, LABEL_MEANINGS, LABEL_NAMES, list } from '../words.ts';

function sources({ pages }: SiteRecord): Html {
  const versions = pages.flatMap((page) => page.versions.map(({ version }) => version));
  const from = (source: Source): number => versions.filter((version) => version.source === source).length;
  const copied = pages.filter((page) => page.versions.some(({ version }) => isArchived(version))).length;
  return html`<p>The text comes from the GOV.UK Content API, the public interface that GOV.UK offers for reuse. It holds the same words as the web pages, without their layout. The record holds ${count(from('govuk-content-api'), 'text')} from that source.</p>
${copied > 0
    ? html`<p>For the time before the daily checks, the record holds ${count(from('common-crawl'), 'text')} from copies that Common Crawl made of ${copied} of the ${pages.length} pages. Common Crawl is a non-profit body, independent of the government, that copies pages of the whole web now and then and publishes the copies. ${pages.length > copied ? `The other ${pages.length - copied} pages have no earlier wording on record. ` : ''}The copies lie weeks or months apart. Two copies that differ show that the words changed at some time between them, and the record gives both dates. It cannot say on which day the change was made, whether it was made in one step, or whether another wording stood there in between. Such changes are marked with their source and a broken line.</p>`
    : nothing}`;
}

function labelTable(): Html {
  return html`<div class="scroll"><table>
<thead><tr><th scope="col">Label</th><th scope="col">Given for a change of</th></tr></thead>
<tbody>
${(Object.keys(LABEL_NAMES) as ChangeLabel[]).map((label) => html`<tr><th scope="row">${LABEL_NAMES[label]}</th><td>${LABEL_MEANINGS[label]}</td></tr>\n`)}</tbody>
</table></div>`;
}

function labelCheck(sample: LabelSample | undefined, to: Link): Html {
  if (!sample) return html`<p>The labels have not been compared with a reading of real changes yet.</p>`;
  const lines = scores(sample);
  // The sample names its reader as 'Claude Opus 5.5 (claude-opus-5-5), a language model', and the sentence says the last part itself.
  const reader = sample.reader.replace(/,\s*a language model$/i, '');
  return html`<p>${capital(count(sample.passages.length, 'changed passage'))} were drawn at random from ${sample.population.toLocaleString('en-GB')} on ${longDate(sample.drawn)}. None of them was used to correct the rules, although a few may have been seen while the rules were written. A language model, ${reader}, labelled them before it was shown what the rules said. It had also written the rules, and no person has checked its labels yet. The table therefore shows how far the rules agree with that reading, and the two may share the same mistakes.</p>
<div class="scroll"><table class="check">
<thead><tr><th scope="col">Label</th><th scope="col">Of the labels that the rules gave, the reading gave</th><th scope="col">Of the labels that the reading gave, the rules gave</th></tr></thead>
<tbody>
${lines.map(({ name, byReader, byRules, both }) => html`<tr><th scope="row">${name}</th><td>${share(both, byRules)}</td><td>${share(both, byReader)}</td></tr>\n`)}</tbody>
</table></div>
<p>The range in brackets is the 95% interval. Where a label is rare, it is wide and the percentage says little. The figures describe the rules as they stood on the day of the draw. The sample and the reading are <a href="${to('data/labels-sample.json')}">among the downloads</a>.</p>`;
}

/** Days without any check, and pages that cannot be read at present. */
function gaps(record: SiteRecord): Html {
  const days = record.weeks.flatMap((week) => week.days);
  const missed = days.filter((one) => one.run === undefined);
  const failing = record.pages.filter((page) => page.state.failing);
  return html`<p>The daily checks began on ${longDate(record.runs[0]!.date)}. ${
    missed.length === 0 ? 'No day has been missed since.' : `There was no check on ${countInWords(missed.length, 'day')} since: ${list(missed.slice(-10).map((one) => longDate(one.day)))}${missed.length > 10 ? ', and on earlier days' : ''}.`
  } ${failing.length === 0 ? 'Every page could be read at the last attempt.' : `${capital(countInWords(failing.length, 'page'))} could not be read at the last attempt: ${list(failing.map((page) => page.title))}.`}</p>`;
}

export function methodsPage(frame: Frame, record: SiteRecord, sample: LabelSample | undefined): string {
  const meta: PageMeta = {
    address: 'methods/',
    title: 'Methods',
    description: 'How the record is made: sources, daily checks, what is compared, how changes are labelled and how often the labels are right, and what GOV.UK’s date of the last major update and its change notes mean.',
    section: 'methods',
    quotes: false,
  };
  const to = linker(meta);
  // Several names hold an 'and' of their own, so the last one needs a comma before it.
  const topics = record.topics.map((topic) => topic.name.toLowerCase());
  const archived = record.changes.some(({ change }) => isArchived(change));
  const shows = (kind: ReturnType<typeof dateShown>): number => record.pages.filter(({ state }) => dateShown(state.documentType) === kind).length;
  const [unseen, other] = [shows('not-shown'), shows('another-date')];
  // Whole change histories are kept from the first reading that stored one.
  const noteSince = record.pages.flatMap((page) => page.kept.map((note) => note.firstSeen)).sort()[0];
  const main = html`<header class="page-head">
<h1>Methods</h1>
<p class="lede">How the record is made, what it can show and what it cannot.</p>
</header>
<div class="prose">
<h2 id="sources">Where the text comes from</h2>
${sources(record)}
<h2 id="pages">Which pages</h2>
<p>The record covers ${record.pages.length} pages in ${countInWords(record.topics.length, 'topic')}: ${topics.slice(0, -1).join(', ')}, and ${topics.at(-1)!}. They are pages that people act on when they claim, pay, apply or appeal. Pages whose main purpose is to name individuals are left out. The list was drawn up on 16 December 2026 by a language model, Claude Opus 5.5 (claude-opus-5-5), from written criteria: pages on what people pay or can claim, deadlines, rights and duties, visas, tenancies, debt, courts, school and childcare costs and health charges, starting from GOV.UK’s browse pages and main guides. Every address was checked against GOV.UK’s own data. No person has reviewed the list yet, and suggestions for pages to add are welcome.</p>
<h2 id="daily">The daily check</h2>
<p>A program reads every page once a day, early in the morning, at no more than three requests a second. It stores a new version only when the words or the links have changed. It writes a log every day, also when nothing has changed, so that a missed day can be seen. If a page is edited twice between two checks, the record shows the first and the last state and misses the one between.</p>
<p>A change is dated by the check that found it. GOV.UK mostly updates its pages during the day, so a change found in the morning was usually made the day before. Each entry therefore gives the time of the check and the last time at which the old wording was read.</p>
<p>When one check finds changes on very many pages at once, or the same edit on a number of them, the cause is probably a fault or a new template. Such changes are held back until a person has looked at them, and the home page says so.</p>
<h2 id="compared">What is compared</h2>
<p>The text is read as a list of headings, paragraphs, list items and table rows. Identical passages are matched first. The rest are paired by likeness, so that an edited sentence appears as edited and not as one removal and one addition. A passage that stands in another place with the same words is shown once, as moved, and a section that moved as a whole is one move. A move is a minor edit unless the heading or the sentence that introduces the passage differs from the old one in a negation, a word of duty such as ‘must’ or ‘can’, or a condition such as ‘if’. An item that moved from under ‘You can claim if:’ to under ‘You cannot claim if:’, for instance, now says the opposite. A paragraph that was only split in two is not reported.</p>
<p>Where many passages changed, an entry quotes those with the most at stake. Fixed rules choose them, by the figures, deadlines, duties and exclusions in the words that changed. The quoted words are always those of GOV.UK.</p>
<p>Some things are not recorded: images and their descriptions, the numbers of numbered lists, footnote marks, attached files, and the questions of online tools beyond their first page.</p>
<h2 id="labels">How changes are labelled</h2>
<p>Each changed passage gets labels by fixed rules. The rules look for facts in the words before and after, such as an amount, a deadline or the word ‘must’, and give a label when a fact was added, removed or replaced. A fact that only moved within the passage does not count. Two ways of writing the same thing do not count either, such as ‘2 weeks’ and ‘14 days’.</p>
${labelTable()}
<p>A change with any of the first five labels is shown straight away. Changes of links, contact details or wording alone are minor edits and appear when the switch is on. An item added to a list or removed from it counts as a condition, even if it contains none of the words above, because lists mostly say what somebody must have or is judged by. An item that only leads to another page does not. A heading counts when it excludes something, as ‘Who cannot apply’ does, or when a figure or a word of duty in it gives way to another.</p>
<p>The rules read words and do not understand them. They can miss a change of meaning that uses none of these words, such as a form that now goes to another office. They can also label a change that makes no difference.</p>
<h2 id="check">How far the labels agree with a reading</h2>
${labelCheck(sample, to)}
<h2 id="last-major-update">What ‘last major update’ and the notes mean</h2>
<p>GOV.UK’s editing system lets editors <a href="https://insidegovuk.blog.gov.uk/2013/09/09/when-should-you-add-change-notes/">publish an edit as minor</a>. A major edit is meant to set a new date in GOV.UK’s data, the date of the last major update, and can carry a note, which enters the page’s change history and goes to subscribers. A minor one does neither. GOV.UK shows the date on detailed guides and publications, but ${unseen} of the ${record.pages.length} pages in this record show no date to readers, and ${countInWords(other, 'page')} ${other === 1 ? 'shows' : 'show'} a date of another kind.</p>
<p>On guides, the date does not always move when a note is added, and GOV.UK’s data for some guides hold a note dated more than a year after their date of the last major update. The web pages of guides do not show their change history either. A date that stayed the same therefore does not show that an edit was published as minor, and the record never says so. Beside each change it gives only what GOV.UK’s data show. Where neither the date nor the history moved, that does not mean that anybody meant to hide the edit. A rate that rises each April may have been announced in many other places.</p>
<p>The record notes the date and the newest note of the change history before and after each change${noteSince ? html`, and since ${longDate(noteSince)} every note of the history that it reads` : nothing}. Beside a change it quotes the notes that are dated between the two readings. A square mark stands beside an entry only where readers saw a date that stayed the same and the record holds no note dated between the readings.</p>
${archived
    ? html`<p>For changes found in copies from Common Crawl, the two dates can be months apart. If the date moved in that time, it may have moved for one edit and not for another, and the record cannot tell them apart. A note dated in that time may also describe an edit other than the one shown. The copies of guides hold no notes, so the notes beside their changes come from the daily readings.</p>`
    : nothing}
${record.pages.some(({ state }) => state.documentType === 'html_publication')
    ? html`<p>The notes of an HTML publication stand on the publication to which it belongs, which the record does not read yet, so such notes are missing beside its changes.</p>`
    : nothing}
<h2 id="gaps">Gaps</h2>
${gaps(record)}
<p>Times are given as in the United Kingdom. The downloads use UTC.</p>
<h2 id="evidence">Using the record as evidence</h2>
<p>The record is made with care, but nobody certifies it. If a dispute turns on the wording of a page, compare the entry with the copy in the <a href="https://webarchive.nationalarchives.gov.uk/">UK Government Web Archive</a>, which The National Archives keeps, and cite both. Every stored text has a checksum, and the history of the repository shows when each file was added.</p>
</div>`;
  return renderPage(frame, meta, main);
}
