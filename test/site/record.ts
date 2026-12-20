/** A small invented record, written the way the capture writes the real one. */

import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { countChanges, rebuildChanges, wordingChange } from '../../src/history.ts';
import { closeVersion, Store } from '../../src/store.ts';
import type { PageState, StoredChange, StoredVersion } from '../../src/store.ts';
import type { Source, TextBlock, TopicId } from '../../src/types.ts';

export const paragraph = (text: string): TextBlock => ({ kind: 'paragraph', text });
export const item = (text: string): TextBlock => ({ kind: 'list-item', text });
export const title = (text: string, level = 2): TextBlock => ({ kind: 'heading', text, level });
export const row = (...cells: string[]): TextBlock => ({ kind: 'table-row', text: cells.join(' | ') });

interface Sighting {
  seen: string;
  /** The same as `seen` for a single copy in an archive. */
  confirmed?: string;
  blocks: TextBlock[];
  source?: Source;
  publicDate?: string | null;
  documentType?: string;
  sentOutAt?: string;
  /** Found by a run whose changes wait for a person. */
  held?: boolean;
}

export function version(path: string, wording: Sighting, name = 'Example guide'): StoredVersion {
  const { seen, confirmed = seen, blocks, source = 'govuk-content-api', publicDate = '2024-11-06T00:00:00Z', documentType = 'guide', sentOutAt } = wording;
  return {
    path, title: name, documentType, source, seen, lastConfirmed: confirmed, publicUpdatedAt: publicDate, latestChangeNote: null,
    ...(sentOutAt ? { sentOutAt } : {}),
    // A copy from Common Crawl says where its record lies, so that anybody can fetch the same bytes.
    ...(source === 'govuk-content-api' ? {} : { warc: [{ time: seen, path, crawl: 'CC-MAIN-2026-12', file: 'crawl-data/CC-MAIN-2026-12/segments/1/warc/example.warc.gz', offset: 1000, length: 500 }] }),
    hash: createHash('sha256').update(JSON.stringify(blocks)).digest('hex'), blocks,
  };
}

/** The change between two texts of a page, as the record would hold it. */
export function change(before: TextBlock[], after: TextBlock[], more: Partial<StoredChange> = {}): StoredChange {
  const path = '/example';
  const found = wordingChange(
    version(path, { seen: '2026-12-01T05:17:00Z', confirmed: '2026-12-09T05:17:00Z', blocks: before }),
    version(path, { seen: '2026-12-10T05:17:00Z', blocks: after }),
    'benefits',
  );
  if (!found) throw new Error('The two texts do not differ.');
  return { ...found, ...more };
}

function writePage(store: Store, path: string, topic: TopicId, name: string, wordings: Sighting[], events: StoredChange[] = []): PageState {
  const versions = wordings.map((wording) => version(path, wording, name));
  const heldBack = new Set(wordings.filter(({ held }) => held).map(({ seen }) => seen));
  const changes = rebuildChanges(versions, events, topic, []).map((entry) => (heldBack.has(entry.before) ? { ...entry, held: true } : entry));
  versions.forEach((entry) => store.writeVersion(closeVersion(entry, entry.lastConfirmed, entry)));
  store.writeChanges(path, changes);
  const [first, last] = [versions[0]!, versions.at(-1)!];
  return {
    path, topic, title: name, documentType: last.documentType, status: events.length > 0 ? 'withdrawn' : 'live', firstSeen: first.seen, seen: last.seen,
    lastConfirmed: last.lastConfirmed, hash: last.hash, publicUpdatedAt: last.publicUpdatedAt, latestChangeNote: null,
    versions: versions.length, ...countChanges(changes),
  };
}

/**
 * Six pages: one with an archived copy, a note of GOV.UK's between it and the
 * daily record, and a daily change, one with markup in
 * its words, one withdrawn that two sources hold with the same text, one that
 * swings between two wordings, one that shows its date, and one section of a
 * manual with a change that is held back.
 */
export function exampleStore(): Store {
  const store = new Store(mkdtempSync(join(tmpdir(), 'what-it-said-')));
  const rates = (amount: string): TextBlock[] => [title('Rates'), row('', 'Weekly rate'), row('Standard', amount), paragraph('You must tell us within 28 days.')];
  const states = [
    writePage(store, '/example-benefit', 'benefits', 'Example Benefit', [
      { seen: '2026-03-10T19:15:00Z', source: 'common-crawl', blocks: rates('£73.90') },
      { seen: '2026-12-08T05:17:00Z', confirmed: '2026-12-09T05:17:00Z', blocks: rates('£76.70') },
      { seen: '2026-12-10T05:17:00Z', confirmed: '2026-12-11T05:17:00Z', blocks: rates('£80.10') },
      { seen: '2026-12-11T15:00:00Z', confirmed: '2026-12-12T05:17:00Z', blocks: [...rates('£80.10'), paragraph('The form is longer now.')] },
    ]),
    writePage(store, '/guidance/forms-and-fees', 'tax', 'Forms & <fees>', [
      { seen: '2026-12-08T05:17:00Z', confirmed: '2026-12-12T05:17:00Z', blocks: [paragraph('Use the <form> & pay "now".')] },
    ]),
    writePage(store, '/old-scheme', 'housing', 'Old scheme', [
      { seen: '2026-10-02T11:00:00Z', source: 'common-crawl', blocks: [paragraph('This scheme has closed.')] },
      { seen: '2026-12-08T05:17:00Z', confirmed: '2026-12-12T05:17:00Z', blocks: [paragraph('This scheme has closed.')] },
    ], [{
      ...change([paragraph('One.')], [paragraph('Two.')]), id: '/old-scheme@2026-12-09T05:17:00Z', path: '/old-scheme', title: 'Old scheme', topic: 'housing',
      kind: 'withdrawn', after: '2026-12-08T05:17:00Z', before: '2026-12-09T05:17:00Z', blocks: [], labels: [], important: true,
    }]),
    writePage(store, '/swinging', 'work', 'Swinging page', [
      { seen: '2026-12-08T05:17:00Z', blocks: [paragraph('You must pay £10.')] },
      { seen: '2026-12-09T05:17:00Z', blocks: [paragraph('You must pay £12.')] },
      { seen: '2026-12-10T05:17:00Z', blocks: [paragraph('You must pay £10.')] },
      { seen: '2026-12-11T05:17:00Z', confirmed: '2026-12-12T05:17:00Z', blocks: [paragraph('You must pay £12.')] },
    ]),
    writePage(store, '/guidance/example-fees', 'visas', 'Example fees', [
      { seen: '2026-12-08T05:17:00Z', confirmed: '2026-12-09T05:17:00Z', documentType: 'detailed_guide', blocks: [paragraph('The fee is £20.')] },
      { seen: '2026-12-10T05:17:00Z', confirmed: '2026-12-12T05:17:00Z', documentType: 'detailed_guide', sentOutAt: '2026-12-09T16:57:00Z', blocks: [paragraph('The fee is £25.')] },
    ]),
    writePage(store, '/guidance/paying-the-wage/overview', 'work', 'Overview', [
      { seen: '2026-12-08T05:17:00Z', confirmed: '2026-12-11T05:17:00Z', documentType: 'manual_section', blocks: [title('Pay for sleep-in shifts'), paragraph('You must pay workers.')] },
      { seen: '2026-12-12T05:17:00Z', held: true, documentType: 'manual_section', blocks: [title('Pay for sleep-in shifts'), paragraph('You must pay workers. Template fault £99.')] },
    ]),
  ];
  // The whole history of Example Benefit, read on 12 December: one note inside the interval between the copy and the first daily reading.
  store.writeNotes('/example-benefit', [{ date: '2026-04-06T09:30:00Z', note: 'Rates for 2026 to 2027 added.', firstSeen: '2026-12-12T05:17:00Z' }]);
  for (const date of ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-12']) {
    store.writeRun({ date, started: `${date}T05:17:00Z`, finished: `${date}T05:20:00Z`, checked: states.length, changed: [], failed: [] });
  }
  // A failed run must not count as the last check.
  store.writeRun({ date: '2026-12-13', started: '2026-12-13T05:17:00Z', finished: '2026-12-13T05:20:00Z', checked: 1, changed: [], failed: [{ path: '/old-scheme', reason: 'HTTP 503' }, { path: '/example-benefit', reason: 'HTTP 503' }] });
  store.writeIndex({ updated: '2026-12-13T05:20:00Z', extractor: 1, rulesChanged: [], pages: states });
  return store;
}
