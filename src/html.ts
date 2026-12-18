/**
 * Turns the HTML that GOV.UK publishes into text blocks.
 *
 * GOV.UK guidance is written in a small dialect of Markdown, so its HTML uses
 * few elements and regular nesting. This reader covers that dialect and stops
 * with an error on input that has been cut short, because half a page would
 * look like a deletion.
 */

import type { TextBlock, TextBlockKind } from './types.ts';

export interface ElementNode {
  tag: string;
  attributes: Record<string, string>;
  children: HtmlNode[];
}

type HtmlNode = ElementNode | string;

export class HtmlError extends Error {}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title']);

/** Elements that browsers close by themselves when the key element opens. */
const CLOSED_BY: Record<string, { tags: string[]; within: string[] }> = {
  li: { tags: ['li'], within: ['ul', 'ol'] },
  dt: { tags: ['dt', 'dd'], within: ['dl'] },
  dd: { tags: ['dt', 'dd'], within: ['dl'] },
  tr: { tags: ['tr', 'td', 'th'], within: ['table'] },
  td: { tags: ['td', 'th'], within: ['tr', 'table'] },
  th: { tags: ['td', 'th'], within: ['tr', 'table'] },
  thead: { tags: ['thead', 'tbody', 'tfoot'], within: ['table'] },
  tbody: { tags: ['thead', 'tbody', 'tfoot'], within: ['table'] },
  tfoot: { tags: ['thead', 'tbody', 'tfoot'], within: ['table'] },
};

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'caption', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main',
  'nav', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', pound: '£', euro: '€', cent: '¢', yen: '¥',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sbquo: '‚', bdquo: '„',
  hellip: '…', bull: '•', middot: '·', times: '×', divide: '÷', minus: '−', plusmn: '±', deg: '°',
  frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', copy: '©', reg: '®', trade: '™',
  sect: '§', para: '¶', larr: '←', rarr: '→', le: '≤', ge: '≥', ne: '≠', ensp: ' ', emsp: ' ',
  thinsp: ' ', zwnj: '', zwj: '', shy: '', laquo: '«', raquo: '»', eacute: 'é', egrave: 'è', ecirc: 'ê',
  aacute: 'á', agrave: 'à', acirc: 'â', iacute: 'í', icirc: 'î', oacute: 'ó', ocirc: 'ô', uacute: 'ú',
  ucirc: 'û', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç', ntilde: 'ñ', wcirc: 'ŵ', ycirc: 'ŷ',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z][a-z0-9]*));/gi, (whole, hex, decimal, name) => {
    if (name !== undefined) return NAMED_ENTITIES[name] ?? NAMED_ENTITIES[name.toLowerCase()] ?? whole;
    const code = hex !== undefined ? parseInt(hex, 16) : parseInt(decimal, 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

function parseAttributes(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of source.matchAll(/([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const name = match[1]!.toLowerCase();
    if (!(name in attributes)) attributes[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

/** Position just after the '>' that ends the tag opened at `start`. */
function endOfTag(html: string, start: number): number {
  let quote = '';
  for (let i = start; i < html.length; i++) {
    const character = html[i]!;
    if (quote) {
      if (character === quote) quote = '';
    } else if (character === '>') {
      return i + 1;
    } else if ((character === '"' || character === "'") && html[i - 1] === '=') {
      quote = character;
    }
  }
  throw new HtmlError('The HTML ends inside a tag');
}

export function parseHtml(html: string): ElementNode {
  const root: ElementNode = { tag: '#root', attributes: {}, children: [] };
  const open: ElementNode[] = [root];
  const top = (): ElementNode => open[open.length - 1]!;

  const closeImplied = (tag: string): void => {
    if (BLOCK_TAGS.has(tag) && top().tag === 'p') open.pop();
    const rule = CLOSED_BY[tag];
    if (!rule) return;
    for (let i = open.length - 1; i > 0; i--) {
      const ancestor = open[i]!.tag;
      if (rule.within.includes(ancestor)) return;
      if (rule.tags.includes(ancestor)) {
        open.length = i;
        // A new row ends both the open cell and the open row.
        if (tag !== 'tr' || ancestor === 'tr') return;
      }
    }
  };

  let position = 0;
  while (position < html.length) {
    const next = html.indexOf('<', position);
    if (next === -1) {
      top().children.push(decodeEntities(html.slice(position)));
      break;
    }
    if (next > position) top().children.push(decodeEntities(html.slice(position, next)));

    if (html.startsWith('<!--', next)) {
      const end = html.indexOf('-->', next + 4);
      if (end === -1) throw new HtmlError('The HTML ends inside a comment');
      position = end + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(html[next + 1] ?? '')) {
      top().children.push('<');
      position = next + 1;
      continue;
    }

    const end = endOfTag(html, next + 1);
    const inside = html.slice(next + 1, end - 1);
    position = end;
    if (inside.startsWith('!') || inside.startsWith('?')) continue;

    if (inside.startsWith('/')) {
      const tag = inside.slice(1).trim().toLowerCase();
      const index = open.findLastIndex((element) => element.tag === tag);
      if (index > 0) open.length = index;
      continue;
    }

    const name = /^[^\s/>]+/.exec(inside)![0];
    const tag = name.toLowerCase();
    closeImplied(tag);
    const element: ElementNode = { tag, attributes: parseAttributes(inside.slice(name.length)), children: [] };
    top().children.push(element);
    if (VOID_TAGS.has(tag) || inside.endsWith('/')) continue;
    if (RAW_TEXT_TAGS.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, position);
      if (close === -1) throw new HtmlError(`The HTML ends inside <${tag}>`);
      element.children.push(html.slice(position, close));
      position = endOfTag(html, close + 2);
      continue;
    }
    open.push(element);
  }
  return root;
}

export function hasClass(element: ElementNode, name: string): boolean {
  return (element.attributes.class ?? '').split(/\s+/).includes(name);
}

/** Every element that satisfies the test, in document order. Matches inside a match are left out. */
export function findAll(node: ElementNode, test: (element: ElementNode) => boolean): ElementNode[] {
  const found: ElementNode[] = [];
  for (const child of node.children) {
    if (typeof child === 'string') continue;
    if (test(child)) found.push(child);
    else found.push(...findAll(child, test));
  }
  return found;
}

/**
 * White space is collapsed, and characters that take no space are dropped, so
 * that an invisible edit is not recorded as a change of wording.
 */
export function collapse(text: string): string {
  return text.replace(/[­​-‍⁠﻿]/g, '').replace(/[\s  -  ]+/g, ' ').trim();
}

const SKIPPED_TAGS = new Set(['button', 'form', 'iframe', 'img', 'noscript', 'script', 'style', 'svg', 'template', 'video']);

/**
 * Text that a sighted reader does not see, and details of file attachments
 * (type and size) that change whenever a file is replaced.
 */
const SKIPPED_CLASSES = [
  'visually-hidden', 'visuallyhidden', 'govuk-visually-hidden', 'gem-c-skip-link', 'govuk-skip-link',
  'gem-c-attachment__metadata', 'gem-c-attachment__thumbnail', 'gem-c-attachment-link__attribute',
  // Dates and change notes, which web pages carry beside the text.
  'gem-c-metadata', 'gem-c-published-dates', 'published-dates-button-group',
];

const CALLOUT_CLASSES = [
  'application-notice', 'call-to-action', 'contact', 'example', 'highlight-answer', 'information-block', 'summary',
  'advisory', 'gem-c-devolved-nations',
];

/**
 * Footnote markers are left out and the notes themselves are kept. The markers
 * are numbered by the publishing software, so one new note would otherwise
 * mark every later passage as changed.
 */
function isFootnoteMarker(element: ElementNode): boolean {
  const { id = '', role = '' } = element.attributes;
  return (
    (element.tag === 'sup' && id.startsWith('fnref')) ||
    (element.tag === 'a' && (role === 'doc-noteref' || hasClass(element, 'footnote') || hasClass(element, 'reversefootnote')))
  );
}

function isSkipped(element: ElementNode): boolean {
  return (
    SKIPPED_TAGS.has(element.tag) ||
    'hidden' in element.attributes ||
    SKIPPED_CLASSES.some((name) => hasClass(element, name)) ||
    isFootnoteMarker(element)
  );
}

/**
 * One address, one form: 'https://www.gov.uk/pip' and '/pip' are the same
 * link. Links within the page are dropped because they follow heading ids.
 */
export function normaliseHref(href: string): string | null {
  const trimmed = href.trim();
  if (trimmed === '' || trimmed.startsWith('#')) return null;
  const local = trimmed.replace(/^https?:\/\/(?:www\.)?gov\.uk(?=\/|$|#|\?)/i, '');
  return local === '' ? '/' : local;
}

/** Collects text and links until the block ends. */
class InlineText {
  private text = '';
  private links: { start: number; end: number; href: string }[] = [];

  add(text: string): void {
    this.text += text;
  }

  addLink(href: string, write: () => void): void {
    const start = this.text.length;
    write();
    this.links.push({ start, end: this.text.length, href });
  }

  take(): { text: string; links: { text: string; href: string }[] } {
    const links = this.links
      .map(({ start, end, href }) => ({ text: collapse(this.text.slice(start, end)), href }))
      .filter((link) => link.text !== '');
    const taken = { text: collapse(this.text), links };
    this.text = '';
    this.links = [];
    return taken;
  }
}

interface Frame {
  kind: TextBlockKind;
  level?: number;
  /** In a list item or a heading a line break is only a space. */
  lineBreaksSplit: boolean;
}

/** Converts parsed HTML, or an HTML string, to text blocks in reading order. */
export function htmlToBlocks(source: string | ElementNode): TextBlock[] {
  const blocks: TextBlock[] = [];
  const inline = new InlineText();
  let frame: Frame = { kind: 'paragraph', lineBreaksSplit: true };

  const push = (kind: TextBlockKind, text: string, links: { text: string; href: string }[], level?: number): void => {
    if (text === '') return;
    const block: TextBlock = { kind, text };
    if (level !== undefined) block.level = level;
    if (links.length > 0) block.links = links;
    blocks.push(block);
  };

  const flush = (): void => {
    const { text, links } = inline.take();
    if (text === '') return;
    push(frame.kind, text, links, frame.level);
    // A second paragraph in a list item is not another bullet.
    if (frame.kind === 'list-item') frame.kind = 'paragraph';
  };

  const within = (next: Frame, children: HtmlNode[]): void => {
    flush();
    const outer = frame;
    frame = next;
    for (const child of children) visit(child);
    flush();
    frame = outer;
  };

  const visit = (node: HtmlNode): void => {
    if (typeof node === 'string') {
      inline.add(node);
      return;
    }
    if (isSkipped(node)) return;
    const { tag } = node;
    if (tag === 'br') {
      if (frame.lineBreaksSplit) flush();
      else inline.add(' ');
    } else if (tag === 'a') {
      const href = normaliseHref(node.attributes.href ?? '');
      const write = (): void => node.children.forEach(visit);
      if (href === null) write();
      else inline.addLink(href, write);
    } else if (/^h[1-6]$/.test(tag)) {
      within({ kind: 'heading', level: Number(tag[1]), lineBreaksSplit: false }, node.children);
    } else if (tag === 'li') {
      within({ kind: 'list-item', lineBreaksSplit: false }, node.children);
    } else if (tag === 'table') {
      flush();
      for (const caption of findAll(node, (element) => element.tag === 'caption')) {
        within({ kind: 'paragraph', lineBreaksSplit: false }, caption.children);
      }
      for (const row of findAll(node, (element) => element.tag === 'tr')) {
        const cells = row.children
          .filter((child): child is ElementNode => typeof child !== 'string' && (child.tag === 'td' || child.tag === 'th'))
          .map(cellText);
        if (cells.every((cell) => cell.text === '')) continue;
        push('table-row', cells.map((cell) => cell.text).join(' | '), cells.flatMap((cell) => cell.links));
      }
    } else if (CALLOUT_CLASSES.some((name) => hasClass(node, name))) {
      within({ kind: 'callout', lineBreaksSplit: true }, node.children);
    } else if (tag === 'p') {
      // A paragraph keeps the kind of the callout or list item around it.
      flush();
      node.children.forEach(visit);
      flush();
    } else if (BLOCK_TAGS.has(tag)) {
      within({ ...frame, kind: frame.kind === 'list-item' ? 'paragraph' : frame.kind }, node.children);
    } else {
      node.children.forEach(visit);
    }
  };

  const root = typeof source === 'string' ? parseHtml(source) : source;
  root.children.forEach(visit);
  flush();
  return blocks;
}

function cellText(cell: ElementNode): { text: string; links: { text: string; href: string }[] } {
  const inline = new InlineText();
  const visit = (node: HtmlNode): void => {
    if (typeof node === 'string') {
      inline.add(node);
      return;
    }
    if (isSkipped(node)) return;
    const href = node.tag === 'a' ? normaliseHref(node.attributes.href ?? '') : null;
    const separate = node.tag === 'br' || BLOCK_TAGS.has(node.tag);
    if (separate) inline.add(' ');
    if (href === null) node.children.forEach(visit);
    else inline.addLink(href, () => node.children.forEach(visit));
    if (separate) inline.add(' ');
  };
  cell.children.forEach(visit);
  return inline.take();
}

/** All visible text of a node on one line. */
export function plainText(source: string | ElementNode): string {
  return htmlToBlocks(source).map((block) => block.text).join(' ');
}
