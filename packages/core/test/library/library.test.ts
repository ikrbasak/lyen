import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit, createLibrary, createStore } from '#src/index';
import type { Library, Logger, Store, Tool, Tools } from '#src/index';
import { log } from '#test/log';

type Deps = { mail: string };
type Send = Tool<Deps, 'mail', z.ZodString, string>;

const { tool } = createKit<Deps>();
const send: Send = tool({
  id: 'send',
  name: 'Send',
  description: 'Sends a letter',
  input: z.string(),
  needs: ['mail'],
  approve: ({ input }) => input === 'big',
  run: async ({ input, deps }) => `${deps.mail} ${input}`,
});
const own = { id: 'desk', name: 'Desk', description: 'Skills of the desk', log } as const;
const ctx = {
  run: { id: 'one', path: [] },
  step: async <TData>(work: () => Promise<TData>): Promise<TData> => work(),
};

function open(store: Store): Library<{ send: Send }> {
  return createLibrary({ ...own, store, tools: { send } });
}

function letters(instructions: string): { description: string; instructions: string } {
  return { description: 'Writes letters', instructions };
}

async function filled(store: Store): Promise<Library<{ send: Send }>> {
  const library = open(store);
  await library.save('letters', { ...letters('One'), tools: ['send'] }, 'First');
  await library.save('letters', { ...letters('Two'), tools: ['send'] });
  await library.activate('letters', 1);
  return library;
}

async function chosen(library: Library<Tools<never>>, by: string): Promise<string | undefined> {
  const skills = await library.skills(ctx, { by });
  return skills.letters?.instructions;
}

describe('stored skills', () => {
  test('versions are numbered, and only the active one is used', async () => {
    const library = await filled(createStore());

    await expect(library.versions('letters')).resolves.toMatchObject([
      { version: 1, note: 'First' },
      { version: 2 },
    ]);
    await expect(library.read('letters')).resolves.toMatchObject({
      version: 2,
      instructions: 'Two',
    });
    await expect(library.read('letters', { version: 1 })).resolves.toMatchObject({
      description: 'Writes letters',
      instructions: 'One',
      tools: ['send'],
    });
    await expect(chosen(library, 'ada')).resolves.toBe('One');

    await library.activate('letters', 2);

    await expect(chosen(library, 'ada')).resolves.toBe('Two');

    await library.activate('letters', 1);

    await expect(chosen(library, 'ada')).resolves.toBe('One');
  });

  test('a new skill is not used before it is activated, and can be turned off', async () => {
    const library = open(createStore());
    await library.save('letters', letters('One'));

    await expect(library.skills(ctx)).resolves.toStrictEqual({});
    await expect(library.list()).resolves.toStrictEqual([{ name: 'letters' }]);

    await library.activate('letters', 1);

    await expect(library.list()).resolves.toStrictEqual([{ name: 'letters', active: 1 }]);

    await library.deactivate('letters');

    await expect(library.skills(ctx)).resolves.toStrictEqual({});
    await expect(library.versions('letters')).resolves.toHaveLength(1);
  });

  test('several processes can save at once without losing a version', async () => {
    const store = createStore();
    const texts = ['a', 'b', 'c', 'd'];
    const all = await Promise.all(
      texts.map(async (text) => open(store).save('letters', letters(text))),
    );

    expect(all.toSorted((left, right) => left - right)).toStrictEqual([1, 2, 3, 4]);
    await expect(open(store).versions('letters')).resolves.toHaveLength(4);
  });

  test('an unknown tool, a bad name and an empty text are refused', async () => {
    const store = createStore();
    const library = open(store);

    await expect(
      library.save('letters', { ...letters('One'), tools: ['send', 'rm', 'constructor'] }),
    ).rejects.toThrow('Skill "letters" names tools that "desk" does not have: rm, constructor');
    await expect(library.save('My Letters', letters('One'))).rejects.toThrow('lowercase');
    await expect(library.save('letters', letters(' '))).rejects.toThrow('instructions');
    await expect(library.save('letters', { description: '', instructions: 'One' })).rejects.toThrow(
      'description',
    );
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('versions and names that do not exist are refused', async () => {
    const library = await filled(createStore());

    await expect(library.activate('letters', 3)).rejects.toThrow('no version 3 of "letters"');
    await expect(library.read('letters', { version: 3 })).rejects.toThrow('no version 3');
    await expect(library.read('none')).rejects.toThrow('no skill "none"');
    await expect(library.deactivate('none')).rejects.toThrow('no skill "none"');
    await expect(library.skills(ctx, { pin: { letters: 9 } })).rejects.toThrow('no version 9');
    await expect(
      library.activate('letters', 1, { trial: { version: 2, share: 2 } }),
    ).rejects.toThrow('between 0 and 1');
    await expect(
      library.activate('letters', 1, { trial: { version: 7, share: 0.5 } }),
    ).rejects.toThrow('no version 7');
  });

  test('a trial gives a share of the users another version, the same in every process', async () => {
    const store = createStore();
    const library = await filled(store);
    await library.activate('letters', 1, { trial: { version: 2, share: 0.25 } });
    const users = Array.from({ length: 400 }, (_item, at) => `user-${at}`);
    const here = await Promise.all(users.map(async (user) => chosen(library, user)));
    const there = await Promise.all(users.map(async (user) => chosen(open(store), user)));
    const share = here.filter((text) => text === 'Two').length / users.length;

    expect(there).toStrictEqual(here);
    expect(share).toBeGreaterThan(0.17);
    expect(share).toBeLessThan(0.33);
    await expect(library.list()).resolves.toStrictEqual([
      { name: 'letters', active: 1, trial: { version: 2, share: 0.25 } },
    ]);

    await library.activate('letters', 1, { trial: { version: 2, share: 0.5 } });
    const more = await Promise.all(users.map(async (user) => chosen(library, user)));
    const kept = more.filter((_text, at) => here[at] === 'Two');

    expect(new Set(kept)).toStrictEqual(new Set(['Two']));
  });

  test('a pin wins over the active version, and works before anything is active', async () => {
    const library = open(createStore());
    await library.save('letters', letters('One'));
    const skills = await library.skills(ctx, { pin: { letters: 1 } });

    expect(skills.letters).toMatchObject({ id: 'desk/letters', instructions: 'One' });
  });

  test('what is stored wrongly, or names a tool that is gone, does not break a run', async () => {
    const store = createStore();
    await filled(store);
    const lines: unknown[] = [];
    function write(data: unknown): void {
      lines.push(data);
    }
    const heard: Logger = {
      debug: write,
      info: write,
      warn: write,
      error: write,
      child: () => heard,
    };
    const library = createLibrary({ ...own, store, log: heard });
    const [version] = await store.list('library/desk/version/letters/');
    await store.set('library/desk/active/broken', { active: 1 });
    await store.set('library/desk/active/odd', 'odd');
    await store.set('library/desk/version/broken/000000001', { version: 1, tools: 5 });
    const skills = await library.skills(ctx);

    expect(version?.key).toBe('library/desk/version/letters/000000001');
    expect(Object.keys(skills)).toStrictEqual(['letters']);
    expect(skills.letters?.tools).toStrictEqual({});
    expect(lines).toHaveLength(3);
  });
});
