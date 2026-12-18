/** Addresses within the site. They end in a slash, except for files, and start without one. */

import type { TopicId } from '../types.ts';
import { clock, day } from './dates.ts';

/** Where the site is published. Feeds and citations need full addresses. */
export const SITE_URL = (process.env['SITE_URL'] ?? 'https://pablobernabeu.github.io/what-it-said/').replace(/\/*$/, '/');
export const REPOSITORY = 'https://github.com/pablobernabeu/what-it-said';

export const absolute = (address: string): string => new URL(address, SITE_URL).href;

export const pageAddress = (path: string): string => `page${path}/`;
export const topicAddress = (topic: TopicId): string => `topic/${topic}/`;
export const weekAddress = (monday: string): string => `week/${monday}/`;

/** Changes found in copies from Common Crawl have a feed of their own, since they can be months old. */
export const ARCHIVED_FEED = 'archived/feed.xml';

/**
 * The address of a wording must never change, since people will cite it. A day
 * names the first wording found on it. Another wording found later on the same
 * day adds its time.
 */
export function versionAddresses(path: string, seen: string[]): Map<string, string> {
  const taken = new Set<string>();
  return new Map(
    [...seen].sort().map((moment) => {
      const own = day(moment);
      const name = taken.has(own) ? `${own}-${clock(moment).replace(':', '')}` : own;
      taken.add(own);
      return [moment, `${pageAddress(path)}on/${name}/`];
    }),
  );
}

export const changeAnchor = (changeId: string): string => `c${changeId.slice(changeId.indexOf('@') + 1).replace(/[^0-9A-Za-z-]/g, '')}`;

export const liveAddress = (path: string): string => `https://www.gov.uk${path}`;
export const archiveAddress = (path: string): string => `https://webarchive.nationalarchives.gov.uk/ukgwa/*/${liveAddress(path)}`;

/** Common Crawl keeps its copies in large files that can be read in pieces. */
export const crawlAddress = (file: string): string => `https://data.commoncrawl.org/${file}`;

/** Relative address from one page to another, so that the site works under any folder. */
export function relative(from: string, to: string): string {
  const up = '../'.repeat(from.split('/').length - 1);
  return `${up}${to}` || './';
}
