import { describe, expect, test } from 'vitest';
import {
  GuardError,
  cached,
  createCache,
  createKit,
  createMemory,
  createStore,
  mockModel,
} from '#src/index';
import type { Event, Guard, ModelPart, Stream, Verdict } from '#src/index';
import { finish, found, image, page, scripted, search, web, words } from '#test/hosted';
import { log } from '#test/log';

const { agent, guard, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
const other: ModelPart = { type: 'source', id: '2', url: 'https://b.test/ada', title: 'B' };
const answer: readonly ModelPart[] = [search, found, page, other, words('Done'), finish()];

type Plain = Guard<Record<never, never>, never>;

function rule(on: 'output' | 'result', check: (text: string) => Verdict): Plain {
  return guard({
    id: 'rule',
    name: 'Rule',
    description: 'A rule',
    on: [on],
    needs: [],
    check: ({ text }) => check(text),
  });
}

const secret = rule('result', (text) => (text.includes('xyz') ? { block: 'Bad' } : undefined));

// Reads all events of a run that fails.
async function failed(stream: Stream<unknown>): Promise<readonly Event[]> {
  const seen: Event[] = [];

  await expect(
    (async (): Promise<void> => {
      for await (const event of stream) {
        seen.push(event);
      }
      await stream.result;
    })(),
  ).rejects.toThrow(GuardError);

  return seen;
}

describe('what tools of the provider found', () => {
  test('a guard on results ends the run before anything is shown', async () => {
    const { model } = scripted(answer);
    const chat = agent({ ...about, model, hosted: { web }, guards: [secret] });
    const seen = await failed(start({ agents: { chat }, log }).stream('chat', 'Hi'));

    expect(seen.map(({ type }) => type)).toStrictEqual(['start', 'fail']);
  });

  test('a result that a guard changes is marked, so that no provider gets it back', async () => {
    const { model } = scripted(answer);
    const guards = [rule('result', (text) => ({ text: text.replace('xyz', '***') }))];
    const chat = agent({ ...about, model, hosted: { web }, guards });
    const reply = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(reply.messages[0]?.content[1]).toStrictEqual({
      type: 'result',
      id: 's1',
      name: 'web',
      by: 'acme',
      failed: false,
      data: '[{"url":"https://a.test","secret":"***"}]',
      edited: true,
    });
  });

  test('a guard on the output sees sources once, and drops those it would change', async () => {
    const texts: string[] = [];
    const { model } = scripted(answer);
    const guards = [
      rule('output', (text) => {
        texts.push(text);
        return { text: text.replace('ada', '[name]') };
      }),
    ];
    const chat = agent({ ...about, model, hosted: { web }, guards });
    const stream = start({ agents: { chat }, log }).stream('chat', 'Hi');
    const events = await Array.fromAsync(stream);
    const { sources } = await stream.result;

    expect(texts).toStrictEqual(['Done', 'https://a.test\nB https://b.test/ada']);
    expect(sources).toStrictEqual([page]);
    expect(events.map(({ type }) => type)).toStrictEqual([
      'start',
      'start',
      'end',
      'source',
      'text',
      'end',
    ]);
  });

  test('a cache keeps them, but no answer that waits for a result', async () => {
    const parts = [...answer.slice(0, -1), image, finish()];
    const { model, requests } = scripted(parts, [search, finish()], [search, finish()]);
    const saved = cached(model, { cache: createCache(), ttl: 60_000, log });
    const chat = agent({ ...about, model: saved, hosted: { web } });
    const app = start({ agents: { chat }, log });
    const first = await app.run('chat', 'Hi');
    const second = await app.run('chat', 'Hi');
    await app.run('chat', 'Open');
    await app.run('chat', 'Open');

    expect(second.messages).toStrictEqual(first.messages);
    expect(second.files).toStrictEqual([image]);
    expect(requests).toHaveLength(3);
  });

  test('a judge reads what was found but no files, and a refused file is no answer', async () => {
    const { model } = scripted([search, found, page, image, finish()], [words('Done'), finish()]);
    const judge = mockModel([
      '{"reached":false,"missing":"words"}',
      '{"reached":true,"missing":""}',
    ]);
    const chat = agent({ ...about, model, hosted: { web }, goal: { text: 'Words', judge } });
    const reply = await start({ agents: { chat }, log }).run('chat', 'Hi');
    const asked = JSON.stringify(judge.requests[0]?.messages[1]?.content).replaceAll('\\', '');

    expect(asked).toContain('"secret":"xyz"');
    expect(asked).toContain('image/png');
    expect(asked).not.toContain('aGk=');
    expect(asked).not.toContain('"meta"');
    expect(reply).toMatchObject({ files: [], sources: [page], goal: { reached: true } });
  });

  test('memory gives them back in the next turn, and a file does not make it sum up', async () => {
    const big: ModelPart = { type: 'file', data: 'a'.repeat(9000), media: 'image/png' };
    const { model, requests } = scripted(
      [search, found, big, words('One'), finish()],
      [words('Two'), finish()],
    );
    const compact = { model: mockModel([]), tokens: 500, keep: 1 };
    const memory = createMemory({ store: createStore(), compact });
    const chat = agent({ ...about, model, memory, hosted: { web } });
    const app = start({ agents: { chat }, log });
    await app.run('chat', { prompt: 'Hi', thread: 't' });
    await app.run('chat', { prompt: 'And?', thread: 't' });

    expect(requests[1]?.messages[1]).toStrictEqual({
      role: 'assistant',
      content: [search, found, big, { type: 'text', text: 'One' }],
    });
    expect(compact.model.requests).toHaveLength(0);
  });
});
