import { createEvents, createStore, mockModel } from '@lyen/core';
import type { MockModel, ModelRequest, Store, Turn } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import { boot } from '#test/app';
import type { Site } from '#test/app';
import { click, event, mention, slackmock } from '#test/slack/mock';
import type { Shown, SlackMock } from '#test/slack/mock';
import { platformof, shows, wait } from '#test/slack/use';

const hi = { ts: '1700000000.000001', text: 'Hi' };

// What another process finds after a crash. Leases would run out after a while.
async function crashed(store: Store): Promise<Store> {
  const copy = createStore();
  for (const { key, value } of await store.list('')) {
    await copy.set(key, value);
  }
  await copy.clear('lease/');
  return copy;
}

type Frame = { readonly store: Store; readonly shown: readonly Shown[] };

// A store that remembers how it and the chat were before each write of the chat.
function filmed(mock: SlackMock): { readonly store: Store; readonly frames: Promise<Frame>[] } {
  const inner = createStore();
  const frames: Promise<Frame>[] = [];
  async function shoot(shown: readonly Shown[]): Promise<Frame> {
    return { store: await crashed(inner), shown };
  }
  async function before(key: string): Promise<void> {
    if (key.startsWith('chat/')) {
      const frame = shoot(structuredClone(mock.shown));
      frames.push(frame);
      await frame;
    }
  }
  const store: Store = {
    ...inner,
    set: async (key, value) => {
      await before(key);
      await inner.set(key, value);
    },
    delete: async (key) => {
      await before(key);
      await inner.delete(key);
    },
  };
  return { store, frames };
}

function echo(): MockModel {
  return mockModel(Array.from({ length: 20 }, () => 'Hello there'));
}

const pay = [{ name: 'refund', input: { amount: 5 } }];

// Asks for an approval first, and is done once the tool has run.
function payer(): MockModel {
  const turns = Array.from({ length: 5 }, () => (req: ModelRequest): Turn => {
    const last = req.messages.at(-1);
    return last?.role === 'tool' ? 'Paid.' : pay;
  });
  return mockModel(turns);
}

// Approves whatever is open, until the answer is there.
async function settle({ chat }: Site, mock: SlackMock): Promise<void> {
  await vi.waitFor(
    async () => {
      const open = mock.shown.flatMap(({ buttons }) => buttons.slice(0, 1));
      const clicks = open.map(({ value }, at) =>
        click(value, 'U1', `${Date.now()}.${String(at).padStart(6, '0')}`),
      );
      await Promise.all(clicks.map(async (request) => chat.respond(request)));

      expect(open).toStrictEqual([]);
      expect(mock.texts()).toContain('Paid.');
    },
    { ...wait, interval: 100 },
  );
}

describe('processes that stop and that share the work', () => {
  test('a message that was saved is answered by another process', async () => {
    const mock = await slackmock();
    const store = createStore();
    const setup = { platform: platformof(mock), store };
    await boot({ ...setup, model: mockModel([]) }).chat.respond(event(hi));
    boot({ ...setup, model: echo() }).work();
    await shows(mock, ['Hello there']);

    expect(mock.shown).toMatchObject([{ channel: 'D1' }]);
  });

  test('an answer is there once, whenever the process stopped', async () => {
    const mock = await slackmock();
    const { store, frames } = filmed(mock);
    const first = boot({ platform: platformof(mock), store, model: echo() });
    first.work();
    await first.chat.respond(event(hi));
    await vi.waitFor(async () => {
      await expect(store.list('chat/team/done/')).resolves.toHaveLength(1);
      await expect(store.list('chat/team/out/')).resolves.toHaveLength(0);
    }, wait);
    const all = await Promise.all(frames);

    expect(all.length).toBeGreaterThan(4);

    for (const frame of all) {
      const later = await slackmock(frame.shown);
      const next = boot({ platform: platformof(later), store: frame.store, model: echo() });
      next.work();
      await vi.waitFor(async () => {
        await expect(frame.store.list('chat/team/in/')).resolves.toHaveLength(0);
      }, wait);

      expect(later.texts()).toStrictEqual(['Hello there']);

      await next.chat.prune({ age: 0 });

      await expect(frame.store.list('chat/')).resolves.toStrictEqual([]);
    }
  });

  test('several processes answer each message once', async () => {
    const mock = await slackmock();
    const shared = { store: createStore(), events: createEvents() };
    const sites = [echo(), echo(), echo()].map((model) =>
      boot({ platform: platformof(mock), model, ...shared }),
    );
    for (const { work } of sites) {
      work();
    }
    const threads = ['01', '02', '03', '04', '05', '06'];
    await Promise.all(
      threads.flatMap((at) =>
        sites.map(async ({ chat }) =>
          chat.respond(mention({ ts: `1700000000.0000${at}`, text: `Hi ${at}` })),
        ),
      ),
    );
    await vi.waitFor(() => {
      expect(mock.texts()).toStrictEqual(threads.map(() => 'Hello there'));
    }, wait);
    const seen = new Set(mock.shown.map(({ thread }) => thread));

    expect(seen).toStrictEqual(new Set(threads.map((at) => `1700000000.0000${at}`)));
  });

  test('a question that is open is answered in another process', async () => {
    const mock: SlackMock = await slackmock();
    const store = createStore();
    const turns = [[{ name: 'refund', input: { amount: 5 } }], 'Paid.'] as const;
    const first = boot({ platform: platformof(mock), store, model: mockModel(turns) });
    first.work();
    await first.chat.respond(event(hi));
    const yes = await vi.waitFor(() => {
      const value = mock.shown[0]?.buttons[0]?.value;

      expect(value).toBeDefined();

      return value;
    }, wait);
    const next = await crashed(store);
    const model = mockModel(['Paid.']);
    const second = boot({ platform: platformof(mock), store: next, model });
    second.work();
    await second.chat.respond(click(yes));
    await vi.waitFor(() => {
      expect(mock.texts().at(-1)).toBe('Paid.');
    }, wait);

    expect(mock.shown).toHaveLength(2);
  });

  test('an approval counts once, whenever the process stopped', async () => {
    const mock = await slackmock();
    const { store, frames } = filmed(mock);
    const first = boot({ platform: platformof(mock), store, model: payer() });
    first.work();
    await first.chat.respond(event(hi));
    await settle(first, mock);
    const all = await Promise.all(frames);

    expect(all.length).toBeGreaterThan(8);

    for (const frame of all) {
      const later = await slackmock(frame.shown);
      const done: string[] = [];
      const hook = async (input: string): Promise<string> => {
        done.push(input);
        return input;
      };
      const setup = { platform: platformof(later), store: frame.store, model: payer(), hook };
      const next = boot(setup);
      next.work();
      await settle(next, later);

      expect(later.texts().filter((text) => text === 'Paid.')).toHaveLength(1);
      expect(done.length).toBeLessThan(2);
    }
  });
});
