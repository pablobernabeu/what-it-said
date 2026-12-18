import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PoliteClient, classify, fetchPage } from '../src/fetch.ts';
import type { ClientOptions } from '../src/fetch.ts';
import { fixture } from './fixtures.ts';

type Answer = { status: number; body?: string; headers?: Record<string, string> } | Error;

/** A client on a simulated clock that answers from a list. */
function simulate(answers: Answer[], options: ClientOptions = {}) {
  const calls: { url: string; at: number }[] = [];
  let clock = 0;
  const client = new PoliteClient({
    ...options,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    fetch: (async (url: string) => {
      calls.push({ url, at: clock });
      const answer = answers.shift() ?? { status: 200 };
      if (answer instanceof Error) throw answer;
      return new Response(answer.body ?? '{}', { status: answer.status, headers: answer.headers ?? {} });
    }) as unknown as typeof globalThis.fetch,
  });
  return { client, calls };
}

test('requests are at least a third of a second apart', async () => {
  const { client, calls } = simulate([]);
  for (const page of ['1', '2', '3']) await client.get(`https://x/${page}`);
  assert.ok(calls[1]!.at - calls[0]!.at >= 334);
  assert.ok(calls[2]!.at - calls[1]!.at >= 334);
});

test('temporary errors are retried with growing pauses', async () => {
  const { client, calls } = simulate([{ status: 503 }, new Error('socket closed'), { status: 200, body: 'fine' }]);
  assert.equal((await client.get('https://x/')).text, 'fine');
  assert.ok(calls[2]!.at - calls[1]!.at > calls[1]!.at - calls[0]!.at);
});

test('the wait that a server asks for is respected', async () => {
  const { client, calls } = simulate([{ status: 429, headers: { 'retry-after': '40' } }, { status: 200 }]);
  await client.get('https://x/');
  assert.ok(calls[1]!.at >= 40_000);
});

test('a final refusal is returned after the last attempt', async () => {
  const { client, calls } = simulate([{ status: 500 }, { status: 500 }, { status: 500 }], { retryDelaysMs: [1, 1] });
  assert.equal((await client.get('https://x/')).status, 500);
  assert.equal(calls.length, 3);
});

test('answers are sorted into what happened to the page', () => {
  const answer = (status: number, text = ''): ReturnType<typeof classify> => classify('/pip', { status, url: '', text });
  assert.deepEqual(answer(404), { status: 'removed' });
  assert.deepEqual(answer(410), { status: 'removed' });
  assert.deepEqual(answer(403), { status: 'failed', reason: 'HTTP 403' });
  assert.equal(answer(200, '<html>').status, 'failed');
  assert.deepEqual(answer(200, '{"document_type":"gone","base_path":"/pip"}'), { status: 'removed' });
  assert.deepEqual(answer(200, '{"document_type":"guide","base_path":"/new-pip"}'), { status: 'redirected', to: '/new-pip' });

  const read = (path: string, name: string): ReturnType<typeof classify> =>
    classify(path, { status: 200, url: '', text: fixture(`${name}.json`) });
  assert.deepEqual(read('/working-tax-credit', 'redirect'), { status: 'redirected', to: '/tax-credits-have-ended' });
  assert.equal(read(JSON.parse(fixture('withdrawn.json')).base_path as string, 'withdrawn').status, 'withdrawn');
  assert.equal(read('/blind-persons-allowance', 'guide').status, 'ok');
});

test('a calendar is completed from its feed', async () => {
  const { client, calls } = simulate([
    { status: 200, body: '{"document_type":"calendar","base_path":"/bank-holidays","details":{}}' },
    { status: 200, body: fixture('bank-holidays-feed.json') },
  ]);
  const result = await fetchPage('/bank-holidays', client);
  assert.ok(result.status === 'ok' && 'scotland' in result.item.details);
  assert.equal(calls[1]?.url, 'https://www.gov.uk/bank-holidays.json');
});

test('an unreachable page is reported and does not stop the run', async () => {
  const { client } = simulate([new Error('a'), new Error('b')], { retryDelaysMs: [1] });
  assert.deepEqual(await fetchPage('/pip', client), { status: 'failed', reason: 'b' });
});
