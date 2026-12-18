import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextAction, reportOf } from '../scripts/issue.ts';
import type { OpenIssue } from '../scripts/issue.ts';

const issue = (body: string): OpenIssue => ({ number: 7, title: 'The daily capture needs attention', body });

test('the report names the step that failed and keeps what the capture found', () => {
  assert.equal(reportOf(['', 'Commit the record'], { report: 'Found on 2026-12-17:' }), "The step 'Commit the record' failed.\n\nFound on 2026-12-17:");
  assert.equal(reportOf(['Read every page'], null), "The step 'Read every page' failed.");
  assert.equal(reportOf([''], { report: '' }), '');
});

test('one issue is opened, updated only on news, and closed when nothing is left', () => {
  const opened = nextAction(undefined, 'A', 'https://example.org/1');
  assert.deepEqual(opened, { do: 'open', body: 'A\n\nLog of the run: https://example.org/1\n' });
  const asStored = issue('A\r\n\r\nLog of the run: https://example.org/1');
  assert.deepEqual(nextAction(asStored, 'A', 'https://example.org/2'), { do: 'nothing' });
  assert.equal(nextAction(asStored, 'A\n\nB', 'https://example.org/2').do, 'update');
  assert.equal(nextAction(asStored, '', 'https://example.org/2').do, 'close');
  assert.deepEqual(nextAction(undefined, '', 'https://example.org/2'), { do: 'nothing' });
});
