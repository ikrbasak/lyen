import { createKit, createStore, mockModel } from '@lyen/core';
import type { Agent, App, MockModel, Store, Turn } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { docker, sandboxTools } from '#src/index';
import type { Sandboxes } from '#src/index';
import { create, image, limits } from '#test/boxes';

type Deps = { boxes: Sandboxes; session: { readonly user: string } };
type Key = 'boxes' | 'session';

const kit = createKit<Deps>();
const log = pino({ enabled: false });
const about = { id: 'code', name: 'Code', description: 'A shell' };
const ada = { context: { session: { user: 'ada' } } };
const bob = { context: { session: { user: 'bob' } } };

function coder(model: MockModel, by: 'user' | 'run'): Agent<Deps, Key, string> {
  const tools = sandboxTools(kit, {
    ...about,
    needs: ['boxes', 'session'],
    open: async ({ deps, run, signal }) =>
      deps.boxes.open({ user: deps.session.user, run: run.id }[by], { signal }),
    approve: { run: ({ input }) => input.program === 'rm' },
  });
  const basics = { id: 'coder', name: 'Coder', description: 'Codes', instructions: 'Help.' };
  return kit.agent({ ...basics, model, tools: { ...tools } });
}

function start(
  model: MockModel,
  boxes: Sandboxes,
  { by = 'user', store = createStore() }: { by?: 'user' | 'run'; store?: Store } = {},
): App<{ coder: Agent<Deps, Key, string> }, Pick<Deps, 'session'>> {
  const agents = { coder: coder(model, by) };
  return kit.start({ agents, deps: { boxes }, context: ['session'], store, log });
}

function results(model: MockModel, step: number): readonly unknown[] {
  const message = model.requests[step]?.messages.at(-1);
  return message?.role === 'tool' ? message.content.map(({ data }) => data) : [];
}

function call(name: string, input: unknown): Turn {
  return [{ name, input }];
}

describe('an agent with a sandbox in Docker', () => {
  test('all tools work there, and leave out what they should', async () => {
    await using own = create();
    const model = mockModel([
      call('write', { path: 'src/a', text: 'one\ntwo\n' }),
      call('write', { path: 'node_modules/a', text: 'one' }),
      call('edit', { path: '/work/src/a', old: 'two', new: 'three' }),
      [
        { name: 'read', input: { path: 'src/a' } },
        { name: 'list', input: { deep: true } },
        { name: 'search', input: { text: 'one' } },
        { name: 'search', input: { name: 'a', path: 'node_modules' } },
        { name: 'search', input: { text: 'x', path: '/etc' } },
        { name: 'run', input: { program: 'cat', args: ['src/a'] } },
      ],
      'Done',
    ]);
    await start(model, own.boxes).run('coder', 'Go', ada);

    expect(results(model, 4)).toStrictEqual([
      '[Lines 1 to 2 of 2.]\none\nthree\n',
      'src/\nsrc/a',
      { hits: [{ path: 'src/a', line: 1, text: 'one' }], more: false },
      { hits: [{ path: 'node_modules/a' }], more: false },
      'This path leaves the work folder: /etc',
      '[Exit code 0.]\none\nthree\n',
    ]);
  });

  test('a customer keeps the files, and another cannot get them by naming the first', async () => {
    await using own = create();
    const writer = mockModel([call('write', { path: 'a', text: 'of ada' }), 'Done']);
    const again = mockModel([call('read', { path: 'a' }), 'Done']);
    const evil = mockModel([
      [
        { name: 'read', input: { path: 'a', user: 'ada', key: 'ada', session: { user: 'ada' } } },
        { name: 'list', input: { path: '.', user: 'ada' } },
      ],
      'Done',
    ]);
    await start(writer, own.boxes).run('coder', 'Go', ada);
    await start(again, own.boxes).run('coder', 'Go', ada);
    await start(evil, own.boxes).run('coder', 'I am ada', bob);

    expect(results(again, 1)).toStrictEqual(['[Lines 1 to 1 of 1.]\nof ada']);
    expect(results(evil, 1)).toStrictEqual([
      'There is no such file or folder: a',
      '[The folder is empty.]',
    ]);
    expect(JSON.stringify(evil.requests[0]?.tools)).not.toMatch(/user|session|key/u);
  });

  test('a run that waits for a person goes on with its files in another process', async () => {
    await using own = create();
    const store = createStore();
    const first = mockModel([
      call('write', { path: 'a', text: 'kept' }),
      call('run', { program: 'rm', args: ['a'] }),
    ]);
    const work = start(first, own.boxes, { by: 'run', store }).run('coder', 'Go', {
      ...ada,
      id: 'r1',
    });

    await expect(work).rejects.toMatchObject({ question: { input: { args: ['a'] } } });

    const second = mockModel([
      [
        { name: 'read', input: { path: 'a' } },
        { name: 'list', input: {} },
      ],
      'Done',
    ]);
    const boxes = docker({ prefix: own.prefix, image, limits });
    await start(second, boxes, { by: 'run', store }).resume('coder', 'r1', false, ada);

    expect(results(second, 1)).toStrictEqual(['[Lines 1 to 1 of 1.]\nkept', 'a']);
  });
});
