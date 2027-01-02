import { describe, expect, test, vi } from 'vitest';
import { createStore, mockModel } from '#src/index';
import type { Entry, Store } from '#src/index';
import { open, shows, talk } from '#test/talk/page';
import type { Page } from '#test/talk/page';
import { begin, boot, context } from '#test/talk/talk';
import type { Process } from '#test/talk/talk';

// A process that stops between noting the next run of a conversation and saving it, and another one
// on the same store that counts how often it looks for the next run.
function gap(): {
  readonly slow: Store;
  readonly other: Store;
  readonly noted: Promise<boolean>;
  readonly go: () => void;
  readonly looks: () => number;
} {
  const store = createStore();
  const [noted, gate] = [Promise.withResolvers<boolean>(), Promise.withResolvers<boolean>()];
  const now = { looks: 0 };
  return {
    slow: {
      ...store,
      add: async (key, value): Promise<boolean> => {
        const isNew = await store.add(key, value);
        if (key.includes('/turn/')) {
          noted.resolve(true);
          await gate.promise;
        }
        return isNew;
      },
    },
    other: {
      ...store,
      list: async (prefix, more): Promise<readonly Entry[]> => {
        now.looks += Number(prefix.endsWith('/turn/'));
        return store.list(prefix, more);
      },
    },
    noted: noted.promise,
    go: (): void => {
      gate.resolve(true);
    },
    looks: () => now.looks,
  };
}

type Gap = ReturnType<typeof gap>;

function pair({ slow, other }: Gap): readonly [Process, Process] {
  const model = mockModel(['Hello there']);
  return [boot(model, { store: slow }), boot(model, { store: other })];
}

async function looked({ looks }: Gap, times: number): Promise<void> {
  await vi.waitFor(
    () => {
      expect(looks()).toBeGreaterThanOrEqual(times);
    },
    { timeout: 4000 },
  );
}

async function say(app: Process): Promise<unknown> {
  begin(app);
  return app.say('chat', { prompt: 'Hi', thread: 't', user: 'ada' }, { context });
}

// Two looks, so that what the first one found would be on the page.
async function waits(own: Gap, page: Page, said: Promise<unknown>): Promise<void> {
  await looked(own, own.looks() + 2);

  expect(page.all).toStrictEqual([]);

  own.go();
  await said;
  await shows(page, talk);
}

describe('listening while another process has noted a run, but not saved it', () => {
  test('waits for it, if it listened before', async () => {
    const own = gap();
    const [app, other] = pair(own);
    const page = open(other);
    await looked(own, 2);
    const said = say(app);
    await own.noted;

    await expect(waits(own, page, said)).resolves.toBeUndefined();
  });

  test('waits for it, if it begins to listen then', async () => {
    const own = gap();
    const [app, other] = pair(own);
    const said = say(app);
    await own.noted;

    await expect(waits(own, open(other), said)).resolves.toBeUndefined();
  });
});
