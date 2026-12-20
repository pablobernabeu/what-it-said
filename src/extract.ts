/**
 * Takes the text of a page from its Content API entry.
 *
 * Only the page's own words are recorded. These are left out because they
 * change without any edit to the guidance, or because readers do not see them:
 * related links and collections, breadcrumbs and topics, the publishing
 * organisations, the list of translations, sizes and types of attached files,
 * heading ids, abbreviation titles, footnote numbers, images, and text meant
 * for screen readers only. Numbers of ordered lists are not recorded either,
 * since the source holds none.
 */

import { htmlToBlocks, normaliseHref, collapse } from './html.ts';
import type { ContentItem } from './fetch.ts';
import type { ChangeNote, PageVersion, TextBlock } from './types.ts';

/**
 * Raise this number whenever a change to the rules here or in `html.ts` alters
 * the text taken from an unchanged page. The next capture then starts a new
 * baseline and reports no changes that only the rules have made.
 */
export const EXTRACTOR_VERSION = 1;

export class ExtractError extends Error {}

export interface ExtractedPage {
  title: string;
  documentType: string;
  publicUpdatedAt: string | null;
  latestChangeNote: PageVersion['latestChangeNote'];
  /**
   * Every entry of the page's change history, newest first. Null where the
   * entry has no history at all, as distinct from an empty one.
   */
  changeHistory: ChangeNote[] | null;
  /** When GOV.UK last sent the page out, for whatever reason. */
  sentOutAt: string | null;
  blocks: TextBlock[];
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '');
const asList = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((entry) => typeof entry === 'object' && entry !== null) : [];

const heading = (text: string, level: number): TextBlock[] => {
  const clean = collapse(text);
  return clean === '' ? [] : [{ kind: 'heading', text: clean, level }];
};

const paragraph = (text: string): TextBlock[] => {
  const clean = collapse(text);
  return clean === '' ? [] : [{ kind: 'paragraph', text: clean }];
};

/** A heading only where there is text to go under it. */
const section = (title: string, html: unknown): TextBlock[] => {
  const blocks = htmlToBlocks(asText(html));
  return blocks.length === 0 ? [] : [...heading(title, 2), ...blocks];
};

/** The 'part' block that opens each part of a guide. */
export function partHeading(title: string): TextBlock {
  return { kind: 'part', text: collapse(title) };
}

function guide(details: Record<string, unknown>): TextBlock[] {
  return asList(details.parts).flatMap((part) => [partHeading(asText(part.title)), ...htmlToBlocks(asText(part.body))]);
}

/** A start page: the introduction, the button and the text around it. */
function transaction(details: Record<string, unknown>): TextBlock[] {
  const button = collapse(asText(details.start_button_text)) || 'Start now';
  const destination = collapse(asText(details.will_continue_on));
  const href = normaliseHref(asText(details.transaction_start_link));
  const start: TextBlock = { kind: 'paragraph', text: destination ? `${button} on ${destination}` : button };
  if (href) start.links = [{ text: button, href }];
  return [
    ...htmlToBlocks(asText(details.introductory_paragraph)),
    start,
    ...section('Before you start', details.more_information),
    ...section('What you need to know', details.what_you_need_to_know),
    ...section('Other ways to apply', details.other_ways_to_apply),
  ];
}

/** Pages that look up a local office or council. */
function lookup(details: Record<string, unknown>): TextBlock[] {
  return ['introduction', 'more_information', 'need_to_know', 'before_results', 'after_results'].flatMap((field) =>
    htmlToBlocks(asText(details[field])),
  );
}

function simpleSmartAnswer(details: Record<string, unknown>): TextBlock[] {
  const nodes = asList(details.nodes).flatMap((node) => [
    ...heading(asText(node.title), 2),
    ...htmlToBlocks(asText(node.body)),
    ...asList(node.options).map((option): TextBlock => ({ kind: 'list-item', text: collapse(asText(option.label)) })),
  ]);
  return [...htmlToBlocks(asText(details.body)), ...nodes];
}

/**
 * The API keeps the words of a smart answer as search terms, the start page
 * first and then every question. Only the start page is taken, because the
 * order and the context of the questions are lost.
 */
function smartAnswer(item: ContentItem): TextBlock[] {
  const terms = Array.isArray(item.details.hidden_search_terms) ? item.details.hidden_search_terms : [];
  const start = collapse(asText(terms[0]));
  const description = collapse(item.description ?? '');
  return [...paragraph(description), ...(start === description ? [] : paragraph(start))];
}

function stepByStep(details: Record<string, unknown>): TextBlock[] {
  const navigation = (details.step_by_step_nav ?? {}) as Record<string, unknown>;
  const steps = asList(navigation.steps).flatMap((step) => [
    ...heading(asText(step.title), 2),
    ...asList(step.contents).flatMap((content) => {
      if (content.type !== 'list') return paragraph(asText(content.text));
      return asList(content.contents).map((entry): TextBlock => {
        const text = collapse([asText(entry.text), asText(entry.context)].join(' '));
        const href = normaliseHref(asText(entry.href));
        return href ? { kind: 'list-item', text, links: [{ text: collapse(asText(entry.text)), href }] } : { kind: 'list-item', text };
      });
    }),
  ]);
  return [...htmlToBlocks(asText(navigation.introduction)), ...steps];
}

const DIVISIONS: Record<string, string> = {
  'england-and-wales': 'England and Wales',
  scotland: 'Scotland',
  'northern-ireland': 'Northern Ireland',
};

const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function calendar(details: Record<string, unknown>): TextBlock[] {
  return Object.entries(details).flatMap(([division, content]) => {
    const events = asList((content as Record<string, unknown> | null)?.events);
    return [
      ...heading(DIVISIONS[division] ?? division, 2),
      ...events.map((event): TextBlock => {
        const date = longDate.format(new Date(`${asText(event.date)}T00:00:00Z`));
        return { kind: 'table-row', text: [date, asText(event.title), asText(event.notes)].filter(Boolean).join(' | ') };
      }),
    ];
  });
}

const NATIONS = ['england', 'scotland', 'wales', 'northern_ireland'];

/** The notice 'Applies to England and Wales', which GOV.UK shows above the text. */
function nations(details: Record<string, unknown>): TextBlock[] {
  const applicability = details.national_applicability as Record<string, { applicable?: boolean; label?: string }> | undefined;
  if (!applicability) return [];
  const names = NATIONS.filter((nation) => applicability[nation]?.applicable).map((nation) => applicability[nation]!.label ?? nation);
  if (names.length === 0) return [];
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return [{ kind: 'callout', text: `Applies to ${list}` }];
}

/** Detailed guides, HTML publications and manual sections: one body under a short summary. */
function longForm(item: ContentItem): TextBlock[] {
  return [...paragraph(item.description ?? ''), ...nations(item.details), ...htmlToBlocks(asText(item.details.body))];
}

/** The front page of a publication, with the titles of its documents. */
function publication(item: ContentItem): TextBlock[] {
  const documents = asList(item.details.attachments).map((attachment): TextBlock => {
    const text = collapse(asText(attachment.title));
    const href = normaliseHref(asText(attachment.url));
    return href ? { kind: 'list-item', text, links: [{ text, href }] } : { kind: 'list-item', text };
  });
  return [...longForm(item), ...(documents.length > 0 ? [...heading('Documents', 2), ...documents] : [])];
}

function body(item: ContentItem): TextBlock[] {
  switch (item.schema_name) {
    case 'guide':
      return guide(item.details);
    case 'answer':
      return htmlToBlocks(asText(item.details.body));
    case 'transaction':
      return transaction(item.details);
    case 'place':
    case 'local_transaction':
      return lookup(item.details);
    case 'simple_smart_answer':
      return simpleSmartAnswer(item.details);
    case 'smart_answer':
      return smartAnswer(item);
    case 'step_by_step_nav':
      return stepByStep(item.details);
    case 'calendar':
      return calendar(item.details);
    case 'detailed_guide':
    case 'html_publication':
    case 'manual_section':
      return longForm(item);
    case 'publication':
      return publication(item);
    default:
      throw new ExtractError(`no rule for pages of type ${item.document_type}`);
  }
}

/** One form for a moment in time, so that equal dates are equal strings. */
export function utc(date: string | null | undefined): string | null {
  if (!date) return null;
  const time = Date.parse(date);
  return Number.isNaN(time) ? null : new Date(time).toISOString().replace('.000Z', 'Z');
}

/**
 * The change history in `details.change_history`, newest first. Notes that
 * share a date keep the order of the source, so that the newest note stays the
 * one that earlier readings stored.
 */
function changeHistory(details: Record<string, unknown>): ChangeNote[] | null {
  if (!Array.isArray(details.change_history)) return null;
  const seen = new Set<string>();
  return asList(details.change_history)
    .map((entry) => ({ date: utc(asText(entry.public_timestamp)) ?? '', note: collapse(asText(entry.note)) }))
    .filter((entry) => entry.date !== '')
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((entry) => {
      const key = JSON.stringify([entry.date, entry.note]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function extractPage(item: ContentItem): ExtractedPage {
  const text = body(item);
  if (text.length === 0) throw new ExtractError('no text found');
  const title = collapse(item.title);
  const history = changeHistory(item.details);
  return {
    title,
    documentType: item.document_type,
    publicUpdatedAt: utc(item.public_updated_at),
    latestChangeNote: history?.[0] ?? null,
    changeHistory: history,
    sentOutAt: utc(item.updated_at),
    // The title opens the text, so that a new title is a recorded change.
    blocks: [{ kind: 'heading', text: title, level: 1 }, ...text],
  };
}
