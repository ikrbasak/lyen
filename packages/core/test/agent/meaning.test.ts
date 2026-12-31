import { describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { Embedder, MockModel, Tool } from '#src/index';
import { log } from '#test/log';

type Deps = Record<never, never>;

const { tool, agent, start } = createKit<Deps>();

function make(id: string, description: string): Tool<Deps, never, z.ZodString, number> {
  return tool({ id, name: id, description, input: z.string(), needs: [], run: async () => 1 });
}

const tools = { refund: make('refund', 'Gives money back'), rain: make('rain', 'Reads the sky') };
const base = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '', tools } as const;

function script(query: string): MockModel {
  const turn = [{ name: 'toolbox', input: { query } }];
  return mockModel([turn, 'Done', turn, 'Done']);
}

function point(text: string): readonly number[] {
  return /money|reimburse/u.test(text) ? [1, 0] : [0, 1];
}

describe('tool search by meaning', () => {
  test('tools are embedded once, and found without a word in common', async () => {
    const embed = vi.fn<Embedder['embed']>(async (texts) => texts.map((text) => point(text)));
    const model = script('reimburse');
    const search = { embedder: { id: 'fake', embed }, top: 1 };
    const app = start({ agents: { chat: agent({ ...base, model, search }) }, log });
    await app.run('chat', 'Hi');
    await app.run('chat', 'Hi');

    expect(model.requests[3]?.tools.map(({ name }) => name)).toStrictEqual(['refund', 'toolbox']);
    expect(embed.mock.calls.map(([texts]) => texts)).toStrictEqual([
      ['refund: Gives money back', 'rain: Reads the sky'],
      ['reimburse'],
      ['reimburse'],
    ]);
  });

  test('words are used while the embedder fails, and it is tried again', async () => {
    const embed = vi.fn<Embedder['embed']>(async (texts) => texts.map((text) => point(text)));
    embed.mockRejectedValueOnce(new Error('offline'));
    const model = script('sky');
    const search = { embedder: { id: 'fake', embed }, top: 1 };
    const app = start({ agents: { chat: agent({ ...base, model, search }) }, log });
    await app.run('chat', 'Hi');
    await app.run('chat', 'Hi');

    expect(model.requests[1]?.tools.map(({ name }) => name)).toStrictEqual(['rain', 'toolbox']);
    expect(model.requests[3]?.tools.map(({ name }) => name)).toStrictEqual(['rain', 'toolbox']);
    expect(embed).toHaveBeenCalledTimes(3);
  });

  test('a stopped run does not fall back to words', async () => {
    const stop = new AbortController();
    const embed = vi.fn<Embedder['embed']>(async () => {
      stop.abort(new Error('stopped'));
      throw new Error('offline');
    });
    const model = script('sky');
    const chat = agent({ ...base, model, search: { embedder: { id: 'fake', embed } } });

    await expect(
      start({ agents: { chat }, log }).run('chat', 'Hi', { signal: stop.signal }),
    ).rejects.toThrow('stopped');
    expect(model.requests).toHaveLength(1);
  });
});
