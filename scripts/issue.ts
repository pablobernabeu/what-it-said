/**
 * Keeps one open issue for whatever needs attention: opens it, updates it when
 * the report has changed, and closes it when nothing is left. Run by the
 * workflows with the token of the job:
 *
 *   node scripts/issue.ts --title 'The daily capture needs attention' \
 *     --summary summary.json --failed 'Commit the record' --log <link>
 *
 * `--summary` names the file that the capture writes. `--failed` names a step
 * that failed and can be repeated. Empty values are ignored, so that a
 * workflow can pass them without asking first.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

export interface OpenIssue {
  number: number;
  title: string;
  body: string;
}

type Action =
  | { do: 'nothing' }
  | { do: 'open'; body: string }
  | { do: 'update' | 'close'; number: number; body: string };

const LOG_LINE = /\n+Log of the run: \S+\s*$/;

/** GitHub may return a text with other line ends than it was given. */
const withoutLog = (body: string): string => body.replaceAll('\r', '').replace(LOG_LINE, '').trim();

export function reportOf(failedSteps: string[], summary: { report: string } | null): string {
  const steps = failedSteps.filter((step) => step !== '').map((step) => `The step '${step}' failed.`);
  return [...steps, summary?.report ?? ''].filter((part) => part !== '').join('\n\n');
}

/** An issue whose text would stay the same is left alone, so that nobody is sent the same news every day. */
export function nextAction(issue: OpenIssue | undefined, report: string, log: string): Action {
  const body = `${report}\n\nLog of the run: ${log}\n`;
  if (report === '') return issue ? { do: 'close', number: issue.number, body: `Nothing is left to do.\n\nLog of the run: ${log}\n` } : { do: 'nothing' };
  if (!issue) return { do: 'open', body };
  return withoutLog(issue.body) === report.trim() ? { do: 'nothing' } : { do: 'update', number: issue.number, body };
}

function main(): void {
  const { values } = parseArgs({
    options: {
      title: { type: 'string' },
      summary: { type: 'string', default: '' },
      failed: { type: 'string', multiple: true, default: [] },
      log: { type: 'string', default: '' },
    },
  });
  if (!values.title) throw new Error('Give the title of the issue with --title.');
  const gh = (args: string[], input?: string): string => execFileSync('gh', args, { encoding: 'utf8', input: input ?? '' });

  const summary = existsSync(values.summary) ? (JSON.parse(readFileSync(values.summary, 'utf8')) as { report: string }) : null;
  // Only an issue that a workflow opened is changed, whoever else uses the same title.
  const open = JSON.parse(gh(['issue', 'list', '--app', 'github-actions', '--state', 'open', '--limit', '200', '--json', 'number,title,body'])) as OpenIssue[];
  const action = nextAction(open.find((issue) => issue.title === values.title), reportOf(values.failed, summary), values.log);

  if (action.do === 'open') gh(['issue', 'create', '--title', values.title, '--body-file', '-'], action.body);
  if (action.do === 'update') {
    gh(['issue', 'edit', String(action.number), '--body-file', '-'], action.body);
    // An edit notifies nobody. A comment does.
    gh(['issue', 'comment', String(action.number), '--body-file', '-'], `The list has changed. It now reads:\n\n${action.body}`);
  }
  if (action.do === 'close') {
    gh(['issue', 'comment', String(action.number), '--body-file', '-'], action.body);
    gh(['issue', 'close', String(action.number)]);
  }
  console.log(`Issue: ${action.do}`);
}

if (import.meta.main) main();
