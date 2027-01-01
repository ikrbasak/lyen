import { createKit } from '@lyen/core';
import type { Model } from '@lyen/core';
import { apis } from '@lyen/providers';
import type { Say } from '@lyen/providers';
import { describe, expect, test } from 'vitest';
import { about, live, log, weather } from '#test/live/setup';

const { agent, start } = createKit();

// Whose turn it is, if they take turns.
function turn([first, second]: readonly [Model, Model], steps: number): Model {
  return steps % 2 === 0 ? first : second;
}

const pairs = apis.flatMap((from) => apis.filter((to) => to !== from).map((to) => ({ from, to })));

const cities = ['Rome', 'Oslo'].map((city): Say => ({ call: 'weather', input: { city } }));

describe('from one real provider to another', () => {
  test.each(pairs)('goes on in the middle of a run: $from to $to', async ({ from, to }) => {
    const first = await live(from, [
      { say: [{ think: 'Two cities.' }, { text: 'Let me look.' }, ...cities] },
      { fail: 'overloaded' },
      { fail: 'busy' },
    ]);
    const second = await live(to, [
      { say: [{ think: 'One more.' }, { call: 'weather', input: { city: 'Bern' } }] },
      { say: [{ text: 'All clear.' }] },
    ]);
    const chat = agent({
      ...about,
      model: [first.model, second.model],
      tools: { weather },
      settings: { reasoning: 'low' },
    });
    const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');
    const sent = JSON.stringify(second.server.requests[1]?.body);

    expect(first.server.refused).toStrictEqual([]);
    expect(second.server.refused).toStrictEqual([]);
    expect(res.text).toBe('All clear.');
    expect(sent).toMatch(/Let me look.*Rome.*Oslo.*clear.*clear.*Bern.*clear/u);
    expect(sent.match(/Let me look/gu)).toHaveLength(1);
  });

  test.each(pairs)('goes back and forth: $from and $to', async ({ from, to }) => {
    const look: Say = { call: 'weather', input: { city: 'Rome' } };
    const first = await live(from, [
      { say: [{ think: 'A.' }, look] },
      { say: [{ think: 'C.' }, look] },
    ]);
    const second = await live(to, [{ say: [{ think: 'B.' }, look] }, { say: [{ text: 'Done.' }] }]);
    const chat = agent({
      ...about,
      model: first.model,
      tools: { weather },
      settings: { reasoning: 'low' },
      plan: ({ steps }) => ({ model: turn([first.model, second.model], steps) }),
    });
    const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');

    expect(first.server.refused).toStrictEqual([]);
    expect(second.server.refused).toStrictEqual([]);
    expect(res.text).toBe('Done.');
  });

  // Google does not pass on calls that it cannot read itself.
  test.each(pairs.filter(({ from }) => from !== 'google'))(
    'passes on a call with broken JSON: $from to $to',
    async ({ from, to }) => {
      const first = await live(from, [
        { say: [{ call: 'weather', raw: '{"city": "Ro' }] },
        { fail: 'overloaded' },
      ]);
      const second = await live(to, [{ say: [{ text: 'Sorry.' }] }]);
      const model = [first.model, second.model];
      const chat = agent({ ...about, model, tools: { weather } });
      const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');

      expect(second.server.refused).toStrictEqual([]);
      expect(res.text).toBe('Sorry.');
    },
  );

  test.each(['openai', 'anthropic', 'google'] as const)(
    'passes on a call whose id other providers do not take: %s',
    async (to) => {
      const id = `functions.weather:0/${'x'.repeat(60)}`;
      const first = await live('compatible', [
        { say: [{ call: 'weather', input: { city: 'Rome' }, id }] },
        { fail: 'overloaded' },
      ]);
      const second = await live(to, [{ say: [{ text: 'Clear.' }] }]);
      const model = [first.model, second.model];
      const chat = agent({ ...about, model, tools: { weather } });
      const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');

      expect(second.server.refused).toStrictEqual([]);
      expect(res.text).toBe('Clear.');
    },
  );

  test.each(pairs)('continues a conversation: $from to $to', async ({ from, to }) => {
    const first = await live(from, [{ say: [{ think: 'Hm.' }, { text: 'Hi, Ann.' }] }]);
    const second = await live(to, [{ say: [{ text: 'Ann.' }] }]);
    const one = agent({ ...about, model: first.model, settings: { reasoning: 'low' } });
    const two = agent({ ...about, id: 'two', model: second.model });
    const app = start({ agents: { one, two }, log });
    const { messages } = await app.run('one', 'I am Ann.');
    const res = await app.run('two', {
      messages: [
        { role: 'user', content: 'I am Ann.' },
        ...messages,
        { role: 'user', content: 'Who am I?' },
      ],
    });

    expect(second.server.refused).toStrictEqual([]);
    expect(res.text).toBe('Ann.');
  });

  // Many models write an empty line before they call a tool.
  test.each(pairs)('passes on a call after an empty line: $from to $to', async ({ from, to }) => {
    const first = await live(from, [
      { say: [{ text: '\n\n' }, { call: 'weather', input: { city: 'Rome' } }] },
      { fail: 'overloaded' },
    ]);
    const second = await live(to, [{ say: [{ text: 'Clear.' }] }]);
    const model = [first.model, second.model];
    const chat = agent({ ...about, model, tools: { weather } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');

    expect(second.server.refused).toStrictEqual([]);
    expect(res.text).toBe('Clear.');
  });

  test.each(apis)('goes on if a server starts to count its calls again: %s', async (api) => {
    const look = { call: 'weather', id: 'call_0' } as const;
    const { server, model } = await live(api, [
      { say: [{ ...look, input: { city: 'Rome' } }] },
      { say: [{ ...look, input: { city: 'Oslo' } }] },
      { say: [{ text: 'Clear.' }] },
    ]);
    const chat = agent({ ...about, model, tools: { weather } });
    const res = await start({ agents: { chat }, log }).run('chat', 'Weather?');
    const sent = JSON.stringify(server.requests[2]?.body);

    expect(server.refused).toStrictEqual([]);
    expect(res.text).toBe('Clear.');
    expect(sent).toMatch(/Rome.*Rome.*Oslo.*Oslo/u);
    expect(sent).toMatch(/call_0".*call_0".*call_0_2".*call_0_2"/u);
  });
});
