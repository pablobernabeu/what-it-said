/** Identity of text blocks, shared by the capture, the comparison and the store. */

import { createHash } from 'node:crypto';
import type { TextBlock } from './types.ts';

/**
 * Two blocks with the same key say the same thing and link to the same
 * places. The kind is left out: a paragraph that becomes a callout has changed
 * its looks and not its wording.
 */
export function blockKey(block: TextBlock): string {
  return [block.text, ...(block.links ?? []).map((link) => `${link.text}\t${link.href}`)].join('\n');
}

/**
 * Identifies a wording. Link addresses count, so that a link that starts to
 * lead elsewhere is recorded although the visible words are the same.
 */
export function hashBlocks(blocks: TextBlock[]): string {
  return createHash('sha256').update(blocks.map(blockKey).join('\n\n')).digest('hex');
}
