import { describe, expect, test } from 'vitest';
import { createKit, createStore, injection, judge, length, mockModel, pii } from '#src/index';
import type { Event, Guard, Model, ModelPart, Verdict } from '#src/index';
import { finish, found, page, search, web, words } from '#test/hosted';
import { log } from '#test/log';

const { agent, guard, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
type Plain = Guard<Record<never, never>, never>;

const fine = '{"block":false,"reason":""}';
const bad = '{"block":true,"reason":"Rude"}';
const personal = [
  'Write to ada@example.com now, or call +1 (555) 010-9999 or 555 010 9999.',
  'Card 4242 4242 4242 4242, order 4242 4242 4242 4243, from 10.0.0.255.',
  'IBAN DE89 3704 0044 0532 0130 00.\nKey sk-abcdefghijklmnop1234',
].join(' ');

// Streams a text letter by letter, so that every place to cut comes up.
function letters(...texts: readonly string[]): Model {
  let turn = 0;
  return {
    id: 'letters',
    async *stream(): AsyncGenerator<ModelPart> {
      const text = texts[turn] ?? '';
      turn += 1;
      for (const letter of text) {
        yield { type: 'text', text: letter } satisfies ModelPart;
      }
      yield finish();
    },
  };
}

function written(
  events: readonly Event[],
): readonly Extract<Event, { message: string; text: string }>[] {
  return events.flatMap((event) => (event.type === 'text' ? [event] : []));
}

function demand(text: string): Verdict {
  return text === 'good' ? undefined : { retry: 'Not good' };
}

function parts(...list: readonly ModelPart[]): Model {
  return {
    id: 'parts',
    async *stream(): AsyncGenerator<ModelPart> {
      yield* list;
    },
  };
}

type Heard = {
  readonly shown: readonly string[];
  readonly events: readonly Event[];
  readonly end: unknown;
};

async function heard(model: Model, guards: readonly Plain[]): Promise<Heard> {
  const chat = agent({ ...about, model, guards });
  const stream = start({ agents: { chat }, log }).stream('chat', 'Hi');
  const events = await Array.fromAsync(stream);
  const [end] = await Promise.allSettled([stream.result]);
  const shown = written(events).map(({ text }) => text);
  return { shown, events, end: end.status === 'fulfilled' ? end.value.text : end.reason };
}

function rename(from: string, to: string): Plain {
  return guard({
    id: from,
    name: from,
    description: 'Changes a letter',
    on: ['output'],
    needs: [],
    live: (text) => text.length,
    check: ({ text }): Verdict => ({ text: text.replaceAll(from, to) }),
  });
}

describe('guards on live text', () => {
  test('personal data is hidden as well as in the whole text, and people can read along', async () => {
    const whole = await heard(letters(personal), [pii()]);
    const live = await heard(letters(personal), [pii({ live: true })]);

    expect(whole.shown).toHaveLength(1);
    expect(live.shown.length).toBeGreaterThan(8);
    expect(live.shown.join('')).toBe(whole.shown.join(''));
    expect(live.end).toBe(whole.end);
  });

  test('a change of one guard cannot make the next one miss something', async () => {
    const text = 'Card 4242_ 4242_ 4242_ 4242 ok';
    const guards = [rename('_', ''), pii({ live: true })];
    const { shown, end } = await heard(letters(text), guards);

    expect(shown.join('')).toBe('Card [card] ok');
    expect(end).toBe('Card [card] ok');
  });

  test('a model judges some sentences at a time, and knows what came before', async () => {
    const model = mockModel([fine, fine]);
    const polite = judge({
      id: 'p',
      name: 'P',
      rule: 'R',
      model,
      on: ['output'],
      live: { size: 8 },
    });
    const { shown } = await heard(letters('Hi. How are you? Fine'), [polite]);

    expect(shown).toStrictEqual(['Hi. How are you? ', 'Fine']);
    expect(model.requests.map(({ messages }) => messages[1]?.content)).toStrictEqual([
      JSON.stringify({ text: 'Hi. How are you? ' }),
      JSON.stringify({ before: 'Hi. How are you? ', text: 'Fine' }),
    ]);
  });

  test('a refused piece is never shown, and ends the run and the model', async () => {
    const model = mockModel([fine, bad]);
    const polite = judge({
      id: 'p',
      name: 'P',
      rule: 'R',
      model,
      on: ['output'],
      live: { size: 3 },
    });
    const read: string[] = [];
    const inner = letters('Hi you. Bad one. And so on. And on.');
    const counting: Model = {
      id: 'counting',
      async *stream(req): AsyncGenerator<ModelPart> {
        for await (const part of inner.stream(req)) {
          read.push(part.type);
          yield part;
        }
      },
    };
    const { shown, end } = await heard(counting, [polite]);

    expect(shown).toStrictEqual(['Hi you. ']);
    expect(end).toMatchObject({ name: 'GuardError', guard: 'p', reason: 'Rude' });
    expect(read).toHaveLength('Hi you. Bad one. '.length);
  });

  test('one guard that cannot work on live text holds all of it back', async () => {
    const { shown } = await heard(letters('Hi you. Bye.'), [
      pii({ live: true }),
      length(99, ['output']),
    ]);

    expect(shown).toStrictEqual(['Hi you. Bye.']);
  });

  test('text waits for the check of what a tool of the provider found', async () => {
    const model = parts(search, found, words('a b '), words('c'), finish());
    const guards = [injection({ model: mockModel([bad]), on: ['result'] }), pii({ live: true })];
    const chat = agent({ ...about, model, guards, hosted: { web } });
    const stream = start({ agents: { chat }, log }).stream('chat', 'Hi');

    await expect(Array.fromAsync(stream.text())).resolves.toStrictEqual([]);
    await expect(stream.result).rejects.toThrow('Rude');
  });

  test('blocks stay apart, and sources and calls come after their check', async () => {
    const model = parts(
      { type: 'reasoning', text: 'secret' },
      words('Mail a@b.de. ', '1'),
      page,
      words('Yes', '1'),
      words('Two', '2'),
      finish(),
    );
    const { shown, events, end } = await heard(model, [pii({ live: true, on: ['output'] })]);

    expect(shown).toStrictEqual(['Mail ', '[email]. Yes', 'Two']);
    expect(end).toBe('Mail [email]. YesTwo');
    expect(events.map(({ type }) => type)).toStrictEqual([
      'start',
      'text',
      'text',
      'text',
      'source',
      'end',
    ]);
  });

  test('a second model takes over only if nothing was shown', async () => {
    const broken: Model = {
      id: 'broken',
      async *stream(): AsyncGenerator<ModelPart> {
        yield words('Held');
        throw new Error('Down');
      },
    };
    const chat = agent({
      ...about,
      model: [broken, letters('Fine')],
      guards: [pii({ live: true })],
    });
    const { text } = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(text).toBe('Fine');
  });

  test('a guard asks for another answer, and nobody keeps the refused one', async () => {
    const judging = mockModel([bad, fine]);
    const model = mockModel(['Go away', 'Welcome']);
    const polite = judge({
      id: 'p',
      name: 'P',
      rule: 'R',
      model: judging,
      on: ['output'],
      retry: { max: 1 },
    });
    const chat = agent({ ...about, model, guards: [polite] });
    const stream = start({ agents: { chat }, log }).stream('chat', 'Hi');

    await expect(Array.fromAsync(stream.text())).resolves.toStrictEqual(['Welcome']);

    const { text, steps, usage, messages } = await stream.result;

    expect({ text, steps, usage }).toStrictEqual({
      text: 'Welcome',
      steps: 2,
      usage: { input: 20, output: 10, cached: 0 },
    });
    expect(JSON.stringify(messages)).not.toContain('Go away');
    expect(model.requests[1]?.messages.at(-1)).toMatchObject({ role: 'user', from: 'guard' });
    expect(model.requests[1]?.messages.at(-1)?.content).toContain('Rude');
  });

  test('a live guard can ask for another answer too, and its cost counts', async () => {
    const judging = mockModel([fine, bad, fine]);
    const model = mockModel(['Hello you. Go away. ', 'Welcome']);
    const live = { size: 5 };
    const polite = judge({
      id: 'p',
      name: 'P',
      rule: 'R',
      model: judging,
      on: ['output'],
      live,
      retry: { max: 1 },
    });
    const chat = agent({ ...about, model, guards: [polite] });
    const stream = start({ agents: { chat }, log }).stream('chat', 'Hi');
    const events = await Array.fromAsync(stream);
    const texts = written(events);

    expect(texts.map(({ text }) => text)).toStrictEqual(['Hello you. ', 'Welcome']);
    expect(new Set(texts.map(({ message }) => message)).size).toBe(2);
    await expect(stream.result).resolves.toMatchObject({ usage: { input: 20 }, text: 'Welcome' });
  });

  test('the tries are bounded, also when the run goes on after a failure', async () => {
    const strict = guard({
      id: 'strict',
      name: 'Strict',
      description: 'Never happy',
      on: ['output'],
      needs: [],
      check: ({ text }) => demand(text),
    });
    const model = mockModel(['one', 'two', 'three', 'four', 'good']);
    const chat = agent({ ...about, model, guards: [strict] });
    const app = start({ agents: { chat }, store: createStore(), log });
    const failed = app.run('chat', 'Hi', { id: 'r' });

    await expect(failed).rejects.toMatchObject({ name: 'GuardError', reason: 'Not good' });
    expect(model.requests).toHaveLength(3);
    // Going on asks once more, without a new allowance.
    await expect(app.continue('chat', 'r')).rejects.toThrow('Not good');
    await expect(app.continue('chat', 'r')).resolves.toMatchObject({ text: 'good' });
  });

  test('where nobody can write again, asking for it blocks', async () => {
    const picky = guard({
      id: 'picky',
      name: 'Picky',
      description: 'Refuses',
      on: ['input'],
      needs: [],
      changes: false,
      check: () => ({ retry: 'No' }),
    });
    const { end } = await heard(letters('Hi'), [picky]);

    expect(end).toMatchObject({ name: 'GuardError', on: 'input' });
  });
});
