/**
 * Looks for links of the built site that lead nowhere: `node src/site/check-links.ts`.
 *
 * Every address within the site must be a file, every fragment an id on the
 * page it points to, and every id must occur once. Addresses of other sites are
 * counted and not visited.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { DIST_DIR } from '../build.ts';
import { SITE_URL } from './paths.ts';

export interface LinkReport {
  files: number;
  links: number;
  outside: number;
  problems: string[];
}

interface Document {
  /** Address within the site. */
  address: string;
  links: string[];
  ids: Set<string>;
  repeated: string[];
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&#39;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>' };
const decode = (text: string): string => text.replace(/&(?:amp|#39|quot|lt|gt);/g, (entity) => ENTITIES[entity]!);

/** Feeds carry their links as escaped HTML, so one more level is opened there. */
function read(file: string, address: string): Document {
  const raw = readFileSync(file, 'utf8');
  const text = file.endsWith('.xml') ? decode(raw) : raw;
  const ids = [...text.matchAll(/\sid="([^"]*)"/g)].map((match) => decode(match[1]!));
  return {
    address,
    links: [...text.matchAll(/\s(?:href|src|data-index|data-root|data-address)="([^"]*)"|<loc>([^<]*)<\/loc>/g)].map((match) => decode(match[1] ?? match[2]!)),
    ids: new Set(ids),
    repeated: ids.filter((id, index) => ids.indexOf(id) !== index),
  };
}

const fileOf = (dir: string, address: string): string => {
  const file = join(dir, decodeURIComponent(address));
  return existsSync(file) && statSync(file).isDirectory() ? join(file, 'index.html') : file;
};

export function checkLinks(dir: string): LinkReport {
  const documents = new Map<string, Document>();
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!/\.(?:html|xml)$/.test(name)) continue;
    const address = relative(dir, join(dir, name)).split(sep).join('/').replace(/(^|\/)index\.html$/, '$1');
    documents.set(address, read(join(dir, name), address));
  }

  const report: LinkReport = { files: documents.size, links: 0, outside: 0, problems: [] };
  for (const { address, links, repeated } of documents.values()) {
    for (const id of repeated) report.problems.push(`${address || 'home page'}: the id '${id}' occurs more than once`);
    for (const link of links) {
      const target = new URL(link, SITE_URL + address);
      if (!target.href.startsWith(SITE_URL)) {
        report.outside++;
        continue;
      }
      report.links++;
      const own = target.pathname.slice(new URL(SITE_URL).pathname.length);
      if (!existsSync(fileOf(dir, own))) {
        report.problems.push(`${address || 'home page'}: nothing at '${link}'`);
      } else if (own !== '' && !own.endsWith('/') && statSync(join(dir, decodeURIComponent(own))).isDirectory()) {
        report.problems.push(`${address || 'home page'}: '${link}' needs a slash at its end`);
      } else if (target.hash.length > 1 && !documents.get(own)?.ids.has(decodeURIComponent(target.hash.slice(1)))) {
        report.problems.push(`${address || 'home page'}: no place '${target.hash}' at '${link}'`);
      }
    }
  }
  return report;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { dir: { type: 'string', default: DIST_DIR } } });
  const { files, links, outside, problems } = checkLinks(values.dir);
  console.log(`${links} links within the site in ${files} files, ${outside} to other sites, ${problems.length} problems.`);
  for (const problem of problems.slice(0, 50)) console.error(problem);
  if (problems.length > 0) process.exitCode = 1;
}
