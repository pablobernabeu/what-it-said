/**
 * Serves the built site on this computer only, under the same folder as on
 * GitHub Pages, so that a link which forgets the folder fails here too.
 *
 *   node src/serve.ts [--port 4180] [--dir dist]
 */

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { DIST_DIR } from './build.ts';
import { SITE_URL } from './site/paths.ts';

const HOST = '127.0.0.1';
const BASE = new URL(SITE_URL).pathname;

const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml; charset=utf-8',
};

type Found = { file: string; status: 200 | 404 } | { redirect: string };

/** The same answers as the host gives: a folder needs its slash, and a missing page gets 404.html. */
function find(dir: string, address: string): Found {
  const missing: Found = { file: join(dir, '404.html'), status: 404 };
  const path = decodeURIComponent(new URL(address, 'http://localhost').pathname);
  if (!path.startsWith(BASE)) return { redirect: BASE };
  const file = normalize(join(dir, path.slice(BASE.length)));
  if (file !== normalize(dir) && !file.startsWith(normalize(dir) + sep)) return missing;
  if (!existsSync(file)) return missing;
  if (!statSync(file).isDirectory()) return { file, status: 200 };
  if (!path.endsWith('/')) return { redirect: `${path}/` };
  const index = join(file, 'index.html');
  return existsSync(index) ? { file: index, status: 200 } : missing;
}

export function startServer(port = 0, dir = DIST_DIR): Promise<{ url: string; server: Server }> {
  const server = createServer((request, response) => {
    const found = find(dir, request.url ?? '/');
    if ('redirect' in found) {
      response.writeHead(302, { Location: found.redirect }).end();
      return;
    }
    response.writeHead(found.status, { 'Content-Type': TYPES[extname(found.file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (request.method === 'HEAD') response.end();
    else createReadStream(found.file).on('error', () => response.destroy()).pipe(response);
  });
  return new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      const address = server.address();
      done({ server, url: `http://${HOST}:${typeof address === 'object' ? address!.port : port}${BASE}` });
    });
  });
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { port: { type: 'string', default: '4180' }, dir: { type: 'string', default: DIST_DIR } } });
  if (!existsSync(values.dir)) throw new Error('There is no site to serve yet. Run `npm run build` first.');
  const { url } = await startServer(Number(values.port), resolve(values.dir));
  console.log(`What It Said is at ${url}`);
}
