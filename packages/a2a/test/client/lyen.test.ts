import { createKit, mockModel } from '@lyen/core';
import { describe, expect, test, vi } from 'vitest';
import type { Client } from '#src/index';
import { boot, held } from '#test/app';
import type { Site } from '#test/app';
import { crashed } from '#test/crash';
import { client, office } from '#test/desk';
import type { Office } from '#test/desk';
import type { Host } from '#test/host';
import { log } from '#test/log';
import { open, route } from '#test/peer';
import { call } from '#test/raw';
import { until } from '#test/until';

const prompt = 'Pay me back';
const refund = [{ name: 'refund', input: { amount: 20 } }];
const work = [{ name: 'work', input: 'a' }];

// Both are in this process, but only speak over HTTP. The card names a usual address, so requests
// are sent on to the port of the test.
function reach({ url }: Host): Client {
  return client('http://127.0.0.1/', {
    fetch: async (to, init) => fetch(to.replace('http://127.0.0.1', url), init),
  });
}

async function tasks({ store }: Site): Promise<number> {
  const list = await store.list('a2a/desk/task/');
  return list.length;
}

// Waits until this side knows the task, as it must before a crash.
async function saved({ store }: Office): Promise<void> {
  await until(async () => {
    const all = JSON.stringify(await store.list(''));

    expect(all).toContain('"task":');
  });
}

describe('one app of Lyen with another', () => {
  test('lets a model use the agent, which reads only the words of this app about it', async () => {
    const site = boot({ model: mockModel(['By train']) });
    site.work();
    const travel = reach(await open(site));
    const model = mockModel([[{ name: 'travel', input: { prompt } }], 'Take the train']);
    const { agent, start } = createKit();
    const helper = agent({
      id: 'helper',
      name: 'Helper',
      description: 'Helps',
      model,
      instructions: 'Help.',
      tools: { travel: travel.tool({ approve: false }) },
    });
    const app = start({ agents: { helper }, log });
    const { text } = await app.run('helper', 'A trip');
    const [first] = model.requests;

    expect(text).toBe('Take the train');
    expect(first?.tools).toMatchObject([{ name: 'travel', description: 'Plans trips' }]);
    expect(JSON.stringify(first)).not.toContain('Helps customers');
    expect(JSON.stringify(model.requests[1]?.messages)).toContain('By train');
  });

  test('takes a question to this side and the answer back', async () => {
    const site = boot({ model: mockModel([refund, 'Paid']), server: { ask: true } });
    site.work();
    const { app, work: begin } = office(reach(await open(site)));
    begin();
    const id = await app.queue('travel', { prompt });
    const paused: unknown = await app.result('travel', id).catch((error: unknown) => error);
    await app.answer(id, true);

    expect(paused).toMatchObject({
      question: { state: 'input', text: 'Allow "Refund"? Pays money back\n{"amount":20}' },
    });
    await expect(app.result('travel', id)).resolves.toMatchObject({ text: 'Paid' });
    await expect(tasks(site)).resolves.toBe(1);
  });

  test('asks again if the agent does not take the answer', async () => {
    const site = boot({ model: mockModel([refund, 'Kept']), server: { ask: true } });
    site.work();
    const ask = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce('Well, perhaps')
      .mockResolvedValueOnce(false);
    const { text } = await reach(await open(site)).send(prompt, { ask });

    expect(text).toBe('Kept');
    expect(JSON.stringify(ask.mock.calls[1])).toContain('Answer with');
  });

  test('stops the work of the agent when the run here is stopped', async () => {
    const { hook, begun } = held();
    const site = boot({ model: mockModel([work]), hook });
    site.work();
    const { app, work: begin } = office(reach(await open(site)));
    begin();
    const id = await app.queue('travel', { prompt });
    await begun;
    await app.stop(id);
    await until(async () => {
      const runs = JSON.stringify(await call(site, 'ListTasks', {}));

      expect(runs).toContain('TASK_STATE_CANCELED');
    });
  });

  test('ends with one task, also if both sides crash', async () => {
    const { hook, begun, open: release } = held();
    const more = { model: mockModel([work, 'Done']), hook, server: { retry: { max: 2 } } };
    const site = boot(more);
    const host = await open(site);
    const travel = reach(host);
    const near = office(travel);
    const stops = [site.work(), near.work()];
    const id = await near.app.queue('travel', { prompt }, { retry: { max: 2 } });
    await begun;
    await saved(near);
    const [there, here] = [await crashed(site.store), await crashed(near.store)];
    await Promise.all(stops.map(async (stop) => stop()));
    host.cut();
    const again = boot({ ...more, store: there });
    host.answer = route(again);
    const back = office(travel, here);
    [again, back].map((side) => side.work());
    release('ok');

    await expect(back.app.result('travel', id)).resolves.toMatchObject({ text: 'Done' });
    await expect(tasks(again)).resolves.toBe(1);
  });
});
