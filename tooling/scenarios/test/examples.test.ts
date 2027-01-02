import { spawn } from 'node:child_process';
import path from 'node:path';
import { execPath } from 'node:process';
import { text } from 'node:stream/consumers';
import { serve } from '@lyen/providers';
import type { Answer, Received, Script } from '@lyen/providers';
import { describe, expect, onTestFinished, test } from 'vitest';

const folder = path.join(import.meta.dirname, '../../../examples');

type Ran = { readonly out: string; readonly sent: readonly string[] };

// Runs an example as a person would, but its address of OpenAI is that of a server on this machine.
async function run(name: string, script: Script = []): Promise<Ran> {
  const server = await serve('openai', script);
  onTestFinished(server.close);
  const main = path.join(folder, name, 'src/main.ts');
  const child = spawn(execPath, [main], {
    cwd: path.join(folder, name),
    env: { OPENAI_API_KEY: 'key', OPENAI_BASE_URL: `${server.url}/v1` },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const out = await text(child.stdout);

  expect(child.exitCode ?? 0).toBe(0);
  expect(server.refused).toStrictEqual([]);

  return { out, sent: server.requests.map(({ body }) => JSON.stringify(body)) };
}

function capital({ body }: Received): Answer {
  const all = JSON.stringify(body);
  const country = ['France', 'Italy', 'Spain'].find((name) => all.includes(name)) ?? '';
  const known = ['Paris', 'Rome'].find((name) => all.includes(name));
  return all.includes('function_call_output')
    ? { say: [{ text: known ?? 'I do not know it' }] }
    : { say: [{ call: 'capital', input: { country } }] };
}

describe('examples', () => {
  test('basic gives the model what the tools found', async () => {
    const { out, sent } = await run('basic', [
      {
        say: [
          { call: 'user', input: { id: '1' } },
          { call: 'time', input: {} },
        ],
      },
      { say: [{ text: 'Good morning, Ada!' }] },
    ]);

    expect(out).toContain('Good morning, Ada!');
    expect(sent[1]).toContain('pro');
  });

  test('support asks a person before the bank pays', async () => {
    const { out } = await run('support', [
      { say: [{ call: 'list', input: {} }] },
      { say: [{ call: 'refund', input: { order: '7' } }] },
      { say: [{ text: 'It is on its way.' }] },
    ]);

    expect(out).toMatch(
      /A person is asked: .*refund.*\nThe bank pays back \$240.*\nIt is on its way/u,
    );
  });

  test('support says so if the model only answers', async () => {
    const { out } = await run('support', [{ say: [{ text: 'Which order?' }] }]);

    expect(out).toBe('Which order?\n');
  });

  test('search finds the page of the team', async () => {
    const { out, sent } = await run('search', [
      { say: [{ call: 'search', input: { query: 'refund days' } }] },
      { say: [{ text: 'It takes 5 days.' }] },
    ]);

    expect(out).toBe('It takes 5 days.\n');
    expect(sent[1]).toContain('A refund takes 5 days');
  });

  test('chat-server streams what useChat reads', async () => {
    const { out } = await run('chat-server', [
      { say: [{ call: 'time', input: {} }] },
      { say: [{ text: 'It is nine.' }] },
    ]);

    expect(out).toContain('"type":"tool-output-available"');
    expect(out).toContain('data: [DONE]');
  });

  test('evals passes with one country that it does not know', async () => {
    const { out } = await run('evals', capital);

    expect(out).toContain('Capitals: passed');
    expect(out).toContain('| Spain | 0.00 | 1.00 |');
  });

  test('orders accepts, refuses and waits for the payment', async () => {
    const { out } = await run('orders');

    expect(out).toContain('{ accepted: true }');
    expect(out).toContain('{ accepted: false }');
    expect(out).toContain('Thank you for $1');
  });

  test('recovery goes on in a second process', async () => {
    const { out } = await run('recovery');

    expect(out).toContain('Process one is killed\nProcess two writes the text');
  });
});
