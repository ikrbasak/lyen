import { describe, expect, test, vi } from 'vitest';
import { NotFoundError, createStore, mockModel } from '#src/index';
import type { Heard, Line, Message, Store } from '#src/index';
import { crashed } from '#test/crash';
import { begin, boot, context, held, shared } from '#test/talk/talk';
import type { Process } from '#test/talk/talk';

const opts = { context };
const thread = { thread: 't', user: 'ada' };
const line = (prompt: string): Line => ({ prompt, ...thread });

function textof({ content }: Message): string {
  return JSON.stringify(content);
}

// What a page would show: whole messages and the pieces of new ones, one line each.
function lines(all: readonly Heard[]): readonly string[] {
  const now = { message: '' };
  const res: string[] = [];
  for (const item of all) {
    if (item.type === 'message') {
      const { role } = item.message;
      const said = /"text":"(?<text>[^"]*)"/u.exec(textof(item.message))?.groups?.text;
      res.push(`${role}: ${said ?? textof(item.message).slice(0, 30)}`);
    } else if (item.type === 'text' && item.message === now.message) {
      res.push(`${res.pop()}${item.text}`);
    } else if (item.type === 'text') {
      now.message = item.message;
      res.push(`assistant: ${item.text}`);
    } else if (item.type === 'paused' || item.type === 'ended') {
      res.push(item.type);
    }
  }
  return res;
}

type Page = { readonly all: Heard[]; readonly close: () => void; readonly done: Promise<void> };

function open(app: Process, last?: number): Page {
  const all: Heard[] = [];
  const stop = new AbortController();
  const more = { signal: stop.signal, ...(last !== undefined && { last }) };
  async function read(): Promise<void> {
    for await (const item of app.listen('chat', thread, more)) {
      all.push(item);
    }
  }
  return {
    all,
    done: read(),
    close: (): void => {
      stop.abort();
    },
  };
}

async function shows(page: Page, expected: readonly string[]): Promise<void> {
  await vi.waitFor(
    () => {
      expect(lines(page.all)).toStrictEqual(expected);
    },
    { timeout: 4000 },
  );
}

const talk = ['user: "Hi"', 'assistant: Hello there', 'ended'];

describe('listening to a conversation', () => {
  test('goes on over many runs, for all processes', async () => {
    const both = shared();
    const gate = Promise.withResolvers<boolean>();
    const model = mockModel(['Hello there', 'Fine thanks', 'Bye now']);
    const slow = held(model, 2, gate.promise);
    const [app, other] = [boot(slow, both), boot(slow, both)];
    const pages = [open(app), open(other)] as const;
    begin(app);
    const first = await app.say('chat', line('Hi'), opts);
    await app.result('chat', String(first.run));
    const second = await app.say('chat', line('Well?'), opts);
    await app.result('chat', String(second.run));
    await app.say('chat', line('Bye'), opts);
    await slow.asked;
    // Someone who comes in the middle of it.
    const late = open(other);
    await shows(late, [...talk, 'user: "Well?"', 'assistant: Fine thanks', 'ended', 'user: "Bye"']);
    gate.resolve(true);
    const all = [
      ...talk,
      'user: "Well?"',
      'assistant: Fine thanks',
      'ended',
      'user: "Bye"',
      'assistant: Bye now',
      'ended',
    ];
    await Promise.all([...pages, late].map(async (page) => shows(page, all)));

    expect(late.all.map(({ type }) => type)).toContain('text');
    expect(new Set(late.all.map(({ run }) => run)).size).toBe(3);
  });

  test('shows a message once a run at work has read it, with its id', async () => {
    const gate = Promise.withResolvers<string>();
    const model = mockModel([[{ name: 'work', input: 'a' }], 'Both']);
    const app = boot(model, { ...shared(), hook: async () => gate.promise });
    begin(app);
    const page = open(app);
    await app.say('chat', line('One'), { ...opts, id: 'm1' });
    await vi.waitFor(() => {
      expect(model.requests).toHaveLength(1);
    });
    await app.say('chat', line('Two'), { ...opts, id: 'm2' });
    gate.resolve('ok');
    await shows(page, ['user: "One"', 'user: "Two"', 'assistant: Both', 'ended']);

    const said = page.all.filter((item) => item.type === 'message').map(({ message }) => message);

    expect(said).toStrictEqual([
      { role: 'user', content: 'One', id: 'm1' },
      { role: 'user', content: 'Two', id: 'm2' },
    ]);
  });

  test('tells what a person is asked, now and to those who come later', async () => {
    const model = mockModel([[{ name: 'sure', input: 'Really?' }], 'Done then']);
    const both = shared();
    const app = boot(model, both);
    begin(app);
    const page = open(app);
    const { run = '' } = await app.say('chat', line('Go'), opts);
    await shows(page, ['user: "Go"', 'paused']);
    const late = open(boot(model, both));
    await vi.waitFor(() => {
      expect(late.all.at(-1)).toMatchObject({ type: 'paused', run, question: 'Really?' });
    });
    const before = lines(late.all);
    await app.answer(run, 'yes');
    await shows(page, ['user: "Go"', 'paused', 'assistant: Done then', 'ended']);
    await shows(late, [...before, 'assistant: Done then', 'ended']);

    expect(before).toHaveLength(3);
  });

  test('says why a run ended without an answer, and goes on', async () => {
    const model = mockModel(['Hello there']);
    const slow = held(model, 0, Promise.withResolvers<boolean>().promise);
    const app = boot(slow, shared());
    begin(app);
    const page = open(app);
    const { run = '' } = await app.say('chat', line('Go'), opts);
    await slow.asked;
    await app.stop(run);
    await shows(page, ['user: "Go"', 'ended']);

    expect(page.all.at(-1)).toStrictEqual({ type: 'ended', run, error: `Run ${run} was stopped` });

    await app.say('chat', line('Hi'), opts);
    await shows(page, ['user: "Go"', 'ended', ...talk]);
  });

  test('misses nothing without events, but shows only whole messages', async () => {
    const store = createStore();
    const model = mockModel([[{ name: 'work', input: 'a' }], 'Hello there', 'Second']);
    const app = boot(model, { store });
    const page = open(boot(model, { store }));
    begin(app);
    const first = await app.say('chat', line('Hi'), opts);
    await app.result('chat', String(first.run));
    const second = await app.say('chat', line('And?'), opts);
    await app.result('chat', String(second.run));
    await vi.waitFor(
      () => {
        expect(lines(page.all).filter((text) => text === 'ended')).toHaveLength(2);
      },
      { timeout: 4000 },
    );

    expect(page.all.map(({ type }) => type)).not.toContain('text');
    expect(lines(page.all).filter((text) => !text.startsWith('tool'))).toStrictEqual([
      'user: "Hi"',
      expect.stringContaining('assistant: [{"type":"call"'),
      'assistant: Hello there',
      'ended',
      'user: "And?"',
      'assistant: Second',
      'ended',
    ]);
  });

  test('goes on after a crash with what was saved', async () => {
    const first: Store = createStore();
    const never = held(
      mockModel([[{ name: 'work', input: 'a' }]]),
      1,
      Promise.withResolvers<boolean>().promise,
    );
    const app = boot(never, { store: first });
    begin(app);
    await app.say('chat', line('Hi'), opts);
    await never.asked;
    const next = boot(mockModel(['Hello there']), { store: await crashed(first) });
    const page = open(next);
    begin(next);
    await vi.waitFor(() => {
      expect(lines(page.all).slice(-2)).toStrictEqual(['assistant: Hello there', 'ended']);
    });

    expect(lines(page.all).map((text) => text.split(':')[0])).toStrictEqual([
      'user',
      'assistant',
      'tool',
      'assistant',
      'ended',
    ]);
  });

  test('begins with as many turns as asked for, and ends when told', async () => {
    const app = boot(mockModel(['One', 'Two', 'Hello there']), shared());
    begin(app);
    for (const prompt of ['a', 'b', 'Hi']) {
      const { run } = await app.say('chat', line(prompt), opts);
      await app.result('chat', String(run));
    }
    const [none, one] = [open(app, 0), open(app, 1)];
    await shows(one, talk);
    none.close();
    one.close();
    await Promise.all([none.done, one.done]);

    expect(none.all).toStrictEqual([]);
  });

  test('is only for the user it belongs to, also before the first answer', async () => {
    const app = boot(mockModel(['Hello there']), shared());
    const { run = '' } = await app.say('chat', line('Hi'), opts);
    const bob = async (): Promise<unknown> =>
      Array.fromAsync(app.listen('chat', { thread: 't', user: 'bob' }));

    await expect(bob()).rejects.toThrow(NotFoundError);

    begin(app);
    await app.result('chat', run);

    await expect(bob()).rejects.toThrow(NotFoundError);
    await expect(Array.fromAsync(app.listen('chat', { thread: 't' }))).rejects.toThrow('thread');
  });
});
