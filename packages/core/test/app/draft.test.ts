import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import { draft } from '#src/run/draft';
import { log } from '#test/log';

const { agent, start } = createKit<Record<never, never>>();
const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '' };
const output = z.object({ title: z.string(), tags: z.string().array() });

describe('drafts of an answer', () => {
  test.each([
    ['', undefined],
    ['Sure! {', undefined],
    [' {', '{}'],
    ['{"a', '{}'],
    ['{"a"', '{}'],
    ['{"a":', '{}'],
    ['{"a": "x', '{"a":"x"}'],
    [String.raw`{"a": "x\n\\`, String.raw`{"a":"x\n\\"}`],
    [String.raw`{"a": "x\\\u00e`, String.raw`{"a":"x\\"}`],
    [String.raw`{"a": "\"q\"`, String.raw`{"a":"\"q\""}`],
    ['{"a": 12', '{}'],
    ['{"a": 12,', '{"a":12}'],
    ['{"a": tru', '{}'],
    ['{"a": true, "b": [1, {"c": null}, 2', '{"a":true,"b":[1,{"c":null}]}'],
    ['[[1, 2], [3', '[[1,2],[]]'],
    ['{"a": [], "b": {}}', '{"a":[],"b":{}}'],
    ['{"a": ,', undefined],
  ])('%s', (text, expected) => {
    expect(JSON.stringify(draft(text))).toBe(expected);
  });

  test('every start of a JSON text is read, and the whole is exact', () => {
    const text = String.raw`{"a": [1.5, -2e3, "ä \"q\" \\ \n 😀", {"b": null}], "__proto__": {"c": true}}`;
    const all = Array.from(text, (_letter, at) => draft(text.slice(0, at + 1)));

    expect(all).not.toContain(undefined);
    expect(draft(text)).toStrictEqual(JSON.parse(text));
  });

  test('a stream gives them as the model writes, also in a second try', async () => {
    const model = mockModel(['{"title": "A b", "tags": 5 }', '{"title": "C", "tags": ["x", "y"]}']);
    const app = start({ agents: { chat: agent({ ...about, model, output }) }, log });
    const stream = app.stream('chat', 'Hi');
    const seen = await Array.fromAsync(stream.drafts());

    expect(seen).toStrictEqual([
      {},
      { title: 'A ' },
      { title: 'A b' },
      { title: 'A b', tags: 5 },
      {},
      { title: 'C' },
      { title: 'C', tags: ['x'] },
      { title: 'C', tags: ['x', 'y'] },
    ]);
    await expect(stream.result).resolves.toMatchObject({ data: { title: 'C', tags: ['x', 'y'] } });
  });
});
