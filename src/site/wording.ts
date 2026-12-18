/** The full text of a page as recorded, turned back into headings, lists and tables. */

import type { TextBlock } from '../types.ts';
import { html, nothing } from './html.ts';
import type { Html } from './html.ts';
import { liveAddress } from './paths.ts';

const WEB = /^https?:\/\//;

/** Puts the links back into a text. They are stored in reading order. */
function withLinks(text: string, links: TextBlock['links'] = []): Html {
  const parts: Html[] = [];
  let at = 0;
  for (const link of links) {
    const start = link.text === '' ? -1 : text.indexOf(link.text, at);
    const href = link.href.startsWith('/') ? liveAddress(link.href) : link.href;
    if (start < 0 || !(WEB.test(href) || href.startsWith('mailto:'))) continue;
    parts.push(html`${text.slice(at, start)}<a href="${href}">${link.text}</a>`);
    at = start + link.text.length;
  }
  return html`${parts}${text.slice(at)}`;
}

const cells = (block: TextBlock): string[] => block.text.split(' | ');

/** Links of a row go to the cell that holds their text. */
function cellWithLinks(block: TextBlock, index: number): Html {
  const all = cells(block);
  const text = all[index]!;
  let offset = 0;
  const own = (block.links ?? []).filter((link) => {
    const at = block.text.indexOf(link.text, offset);
    const cell = block.text.slice(0, Math.max(0, at)).split(' | ').length - 1;
    if (at >= 0) offset = at;
    return cell === index;
  });
  return withLinks(text, own);
}

function table(rows: TextBlock[]): Html {
  const [header, ...body] = rows;
  const row = (block: TextBlock): Html =>
    html`<tr>${cells(block).map((_, index) => (index === 0 ? html`<th scope="row">${cellWithLinks(block, 0)}</th>` : html`<td>${cellWithLinks(block, index)}</td>`))}</tr>`;
  const head = cells(header!).map((text, index) => (text === '' ? html`<td></td>` : html`<th scope="col">${cellWithLinks(header!, index)}</th>`));
  return html`<div class="scroll"><table><thead><tr>${head}</tr></thead><tbody>
${body.map(row)}</tbody></table></div>\n`;
}

/** Neighbours that belong in one list or one table. */
function group(blocks: TextBlock[]): TextBlock[][] {
  const groups: TextBlock[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    const joins =
      last?.[0]!.kind === block.kind &&
      (block.kind === 'list-item' || (block.kind === 'table-row' && cells(last[0]!).length === cells(block).length));
    if (joins) last!.push(block);
    else groups.push([block]);
  }
  return groups;
}

export interface Part {
  id: string;
  title: string;
}

export const partsOf = (blocks: TextBlock[]): Part[] =>
  blocks.filter((block) => block.kind === 'part').map((block, index) => ({ id: `part-${index + 1}`, title: block.text }));

/**
 * The text without its first block, the page title, which the page shows as
 * its own heading. Levels follow on from that heading and never skip one,
 * whatever the source did.
 */
export function renderWording(blocks: TextBlock[], title: string): Html {
  const body = blocks[0]?.kind === 'heading' && blocks[0].text === title ? blocks.slice(1) : blocks;
  const inParts = body.some((block) => block.kind === 'part');
  let level = 1;
  let part = 0;
  const heading = (wanted: number, text: string, id?: string): Html => {
    level = Math.min(Math.max(2, wanted), level + 1, 6);
    return html`<h${level}${id ? html` id="${id}"` : nothing}>${text}</h${level}>\n`;
  };
  return html`${group(body).map((blocksOfOne) => {
    const block = blocksOfOne[0]!;
    switch (block.kind) {
      case 'part': return heading(2, block.text, `part-${++part}`);
      case 'heading': return heading((block.level ?? 2) + (inParts ? 1 : 0), block.text);
      case 'list-item': return html`<ul>${blocksOfOne.map((item) => html`<li>${withLinks(item.text, item.links)}</li>`)}</ul>\n`;
      case 'table-row': return table(blocksOfOne);
      case 'callout': return html`<p class="callout">${withLinks(block.text, block.links)}</p>\n`;
      default: return html`<p>${withLinks(block.text, block.links)}</p>\n`;
    }
  })}`;
}
