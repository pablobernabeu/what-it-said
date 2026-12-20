/**
 * Takes the text of a guide, an answer or a detailed guide from its web page.
 *
 * Archived copies exist as pages only. The blocks must equal those that
 * `extract.ts` makes from the API entry of the same wording, or false changes
 * would appear where the archived record meets the daily one.
 */

import { hashBlocks } from './blocks.ts';
import { collapse, findAll, hasClass, htmlToBlocks, parseHtml, plainText } from './html.ts';
import type { ElementNode } from './html.ts';
import { ExtractError, partHeading, utc } from './extract.ts';
import type { ExtractedPage } from './extract.ts';
import type { TextBlock } from './types.ts';

function meta(html: string, name: string): string | null {
  const tag = new RegExp(`<meta[^>]*name="${name}"[^>]*>`).exec(html)?.[0];
  return tag ? (/content="([^"]*)"/.exec(tag)?.[1] ?? null) : null;
}

function mainElement(html: string): ElementNode {
  const start = html.search(/<main[\s>]/);
  const end = html.indexOf('</main>', start);
  if (start === -1 || end === -1) throw new ExtractError('the copy has no complete main section');
  return parseHtml(html.slice(start, end + '</main>'.length));
}

const isBody = (element: ElementNode): boolean => hasClass(element, 'gem-c-govspeak');
const isPageHeading = (element: ElementNode): boolean => element.tag === 'h1';
const isPartOrBody = (element: ElementNode): boolean => isPageHeading(element) || isBody(element);

const contentsList = (main: ElementNode): ElementNode | undefined =>
  findAll(main, (element) => element.tag === 'nav' && hasClass(element, 'gem-c-contents-list'))[0];

interface Question {
  name: string;
  acceptedAnswer: { text: string };
}

/**
 * The first page of a guide describes the whole guide to search engines, with
 * the title and the HTML of every part. One copy of that page is therefore a
 * copy of the guide. Its first part and the titles of all parts are also on
 * the visible page, and the description counts only where it agrees with them.
 */
function describedParts(html: string, main: ElementNode): TextBlock[] | null {
  const descriptions = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  const described = descriptions
    .map((match) => JSON.parse(match[1]!) as { '@type'?: string; mainEntity?: Question[] })
    .find((description) => description['@type'] === 'FAQPage');
  if (!described?.mainEntity) return null;

  const parts = described.mainEntity.map(({ name, acceptedAnswer }) => ({
    title: partHeading(plainText(name)),
    blocks: htmlToBlocks(acceptedAnswer.text),
  }));
  const contents = contentsList(main);
  const listed = contents ? findAll(contents, (element) => element.tag === 'li').map(plainText) : undefined;
  if (listed && JSON.stringify(listed) !== JSON.stringify(parts.map((part) => part.title.text))) {
    throw new ExtractError('the description of the guide lists other parts than its contents');
  }
  const shown = findAll(main, isBody).flatMap((element) => htmlToBlocks(element));
  if (hashBlocks(shown) !== hashBlocks(parts[0]?.blocks ?? [])) {
    throw new ExtractError('the description of the guide differs from the visible text');
  }
  return parts.flatMap((part) => [part.title, ...part.blocks]);
}

/** The print view of a guide holds every part under a numbered heading. */
function printedParts(main: ElementNode): TextBlock[] {
  return findAll(main, (element) => element.tag === 'section').flatMap((part) =>
    findAll(part, isPartOrBody).flatMap((element) =>
      isBody(element) ? htmlToBlocks(element) : [partHeading(plainText(element).replace(/^\d+\.\s+/, ''))],
    ),
  );
}

/** The summary and the notice about nations stand above the body of a detailed guide. */
function aboveBody(main: ElementNode): TextBlock[] {
  const lead = findAll(main, (element) => hasClass(element, 'gem-c-lead-paragraph')).slice(0, 1);
  const nations = findAll(main, (element) => hasClass(element, 'gem-c-devolved-nations'))
    .flatMap((element) => findAll(element, (child) => child.tag === 'h2'))
    .slice(0, 1);
  return [
    ...lead.map((element): TextBlock => ({ kind: 'paragraph', text: plainText(element) })),
    ...nations.map((element): TextBlock => ({ kind: 'callout', text: plainText(element) })),
  ];
}

/** The page lists its changes twice, so the newest date decides. */
function latestNote(main: ElementNode): ExtractedPage['latestChangeNote'] {
  const isNote = (element: ElementNode): boolean => /__change-note(?:\s|$)/.test(element.attributes.class ?? '');
  const items = findAll(main, (element) => element.tag === 'li' && findAll(element, isNote).length > 0);
  const notes = items.flatMap((item) => {
    const date = utc(findAll(item, (element) => element.tag === 'time')[0]?.attributes.datetime);
    const note = findAll(item, isNote)[0];
    return date && note ? [{ date, note: plainText(note) }] : [];
  });
  return notes.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

export function extractWebPage(html: string): ExtractedPage {
  const documentType = meta(html, 'govuk:format') ?? '';
  const main = mainElement(html);
  const title = findAll(main, isPageHeading).map(plainText)[0] ?? '';
  let text: TextBlock[];
  if (documentType === 'guide') text = describedParts(html, main) ?? printedParts(main);
  else if (documentType === 'answer') text = findAll(main, isBody).flatMap((element) => htmlToBlocks(element));
  else if (documentType === 'detailed_guide') {
    text = [...aboveBody(main), ...findAll(main, isBody).slice(0, 1).flatMap((element) => htmlToBlocks(element))];
  } else throw new ExtractError(`no rule for web pages of type '${documentType}'`);

  if (title === '' || text.length === 0) throw new ExtractError('no text found in the copy');
  return {
    title: collapse(title),
    documentType,
    publicUpdatedAt: utc(meta(html, 'govuk:public-updated-at')),
    latestChangeNote: latestNote(main),
    // The whole history is kept from the daily readings only. The back-fill stores versions and no notes.
    changeHistory: null,
    sentOutAt: utc(meta(html, 'govuk:updated-at')),
    blocks: [{ kind: 'heading', text: collapse(title), level: 1 }, ...text],
  };
}
