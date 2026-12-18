import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { interval, readSample, scores, share } from '../../src/site/label-check.ts';
import type { LabelSample } from '../../src/site/label-check.ts';

test('a share is given with its 95% interval', () => {
  assert.equal(share(59, 65), '59 of 65: 91% (81 to 96%)');
  assert.equal(share(4, 4), '4 of 4: 100% (51 to 100%)');
  assert.equal(share(0, 0), 'none');
  const [low, high] = interval(7, 8);
  assert.ok(Math.abs(low - 0.529) < 0.001 && Math.abs(high - 0.978) < 0.001);
});

test('labels of the rules are compared with those of the reader', () => {
  const passage = { id: 'a#1', op: 'changed', context: [], diff: [] } as const;
  const sample = {
    reader: 'A. Reader', drawn: '2026-12-16', population: 10,
    passages: [
      { ...passage, reader: ['amount'], readerImportant: true, rules: ['amount', 'link'] },
      { ...passage, reader: ['date'], readerImportant: true, rules: ['wording'] },
    ],
  } as unknown as LabelSample;
  const of = (name: string) => scores(sample).find((line) => line.name === name);
  assert.deepEqual(of('More than a minor edit'), { name: 'More than a minor edit', byReader: 2, byRules: 1, both: 1 });
  assert.deepEqual(of('Link'), { name: 'Link', byReader: 0, byRules: 1, both: 0 });
});

test('a sample that does not say who read it is not used', () => {
  const dir = mkdtempSync(join(tmpdir(), 'what-it-said-sample-'));
  const file = join(dir, 'sample.json');
  writeFileSync(file, JSON.stringify({ drawn: '2026-12-16', population: 1, passages: [] }));
  assert.equal(readSample(file), undefined);
  writeFileSync(file, JSON.stringify({ reader: 'A. Reader', drawn: '2026-12-16', population: 1, passages: [] }));
  assert.equal(readSample(file)?.reader, 'A. Reader');
  assert.equal(readSample(join(dir, 'none.json')), undefined);
  rmSync(dir, { recursive: true });
});
