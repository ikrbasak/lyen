import { describe, expect, test, vi } from 'vitest';
import { cached, createCache, mockModel } from '#src/index';
import type { Line, MockModel, Span, Tags } from '#src/index';
import { begin, boot, context, held, said, shared } from '#test/talk/talk';

const line = (prompt: string): Line => ({ prompt, thread: 't', user: 'ada' });
const opts = { context };

function call(name: string, input: string): { name: string; input: string }[] {
  return [{ name, input }];
}

async function asked(model: MockModel, count: number): Promise<void> {
  await vi.waitFor(() => {
    expect(model.requests).toHaveLength(count);
  });
}

describe('saying something in a conversation', () => {
  test('a run has the tags of the message that started it', async () => {
    const seen: (Tags | undefined)[] = [];
    const trace = {
      start: ({ tags }: { readonly tags?: Tags | undefined }): Span => {
        seen.push(tags);
        return { end: vi.fn<Span['end']>(), fail: vi.fn<Span['fail']>() };
      },
    };
    const app = boot(mockModel(['Hello']), { trace });
    begin(app);
    const { run } = await app.say('chat', line('Hi'), { ...opts, tags: { plan: 'free' } });
    await app.result('chat', String(run));

    expect(seen).toStrictEqual([{ plan: 'free' }, { plan: 'free' }]);
  });

  test('starts a run, and the next one knows what was said', async () => {
    const model = mockModel(['Hello', 'Fine']);
    const app = boot(model);
    begin(app);
    const first = await app.say('chat', line('Hi'), opts);

    await expect(app.result('chat', String(first.run))).resolves.toMatchObject({ text: 'Hello' });

    const second = await app.say('chat', line('How are you?'), opts);

    await expect(app.result('chat', String(second.run))).resolves.toMatchObject({ text: 'Fine' });
    expect(second.run).not.toBe(first.run);
    expect(said(model)).toStrictEqual(['Hi', 'How are you?']);
  });

  test('gives the model no id, so a kept answer is found again', async () => {
    const model = mockModel(['Hello']);
    const app = boot(cached(model, { cache: createCache(), ttl: 60_000 }));
    begin(app);
    for (const thread of ['a', 'b']) {
      const { run = '' } = await app.say('chat', { ...line('Hi'), thread }, opts);

      await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Hello' });
    }

    expect(model.requests).toHaveLength(1);
    expect(model.requests[0]?.messages).toStrictEqual([{ role: 'user', content: 'Hi' }]);
  });

  test('reaches a run at work before its next step', async () => {
    const gate = Promise.withResolvers<string>();
    const model = mockModel([call('work', 'a'), 'Both']);
    const app = boot(model, { hook: async () => gate.promise });
    begin(app);
    const first = await app.say('chat', line('One'), opts);
    await asked(model, 1);
    const second = await app.say('chat', line('Two'), opts);
    gate.resolve('ok');

    expect(second.run).toBe(first.run);
    await expect(app.result('chat', String(first.run))).resolves.toMatchObject({ text: 'Both' });
    expect(said(model)).toStrictEqual(['One', 'Two']);
  });

  test('is read next to a nudge, and neither is lost', async () => {
    const gate = Promise.withResolvers<string>();
    const model = mockModel([call('work', 'a'), 'Hm', 'Both']);
    const app = boot(model, { hook: async () => gate.promise });
    begin(app);
    const { run = '' } = await app.say('chat', line('One'), opts);
    await asked(model, 1);
    await app.nudge(run, 'Two');
    await app.say('chat', line('Three'), opts);
    gate.resolve('ok');
    await app.result('chat', run);

    expect(said(model)).toHaveLength(3);
    expect(said(model)).toStrictEqual(expect.arrayContaining(['Two', 'Three']));
  });

  test('gets an answer if it comes during the last one', async () => {
    const gate = Promise.withResolvers<boolean>();
    const model = mockModel(['One', 'Two']);
    const slow = held(model, 0, gate.promise);
    const app = boot(slow);
    begin(app);
    await app.say('chat', line('a'), opts);
    await slow.asked;
    await app.say('chat', line('b'), opts);
    gate.resolve(true);
    await asked(model, 2);

    expect(said(model)).toStrictEqual(['a', 'b']);
  });

  test('waits for its own run if it should, and nothing overtakes it', async () => {
    const gate = Promise.withResolvers<boolean>();
    const model = mockModel(['1', '2', '3']);
    const slow = held(model, 0, gate.promise);
    const app = boot(slow);
    begin(app);
    await app.say('chat', line('a'), opts);
    await slow.asked;
    await app.say('chat', line('b'), { ...opts, busy: 'wait' });
    await app.say('chat', line('c'), { ...opts, busy: 'wait' });
    await app.say('chat', line('d'), opts);
    gate.resolve(true);
    await asked(model, 3);

    expect(said(model, 0)).toStrictEqual(['a']);
    expect(said(model, 1)).toStrictEqual(['a', 'b']);
    expect(said(model, 2)).toStrictEqual(['a', 'b', 'c', 'd']);
  });

  test('interrupts a model and a tool, and gives the tool call up', async () => {
    const seen = vi.fn<(input: string) => void>();
    const model = mockModel([call('work', 'a'), 'Stopped']);
    const app = boot(model, {
      hook: async (input, signal) => {
        seen(input);
        const cut = Promise.withResolvers<string>();
        signal.addEventListener('abort', () => {
          cut.reject(signal.reason);
        });
        return cut.promise;
      },
    });
    begin(app);
    const { run } = await app.say('chat', line('Go'), opts);
    await vi.waitFor(() => {
      expect(seen).toHaveBeenCalledTimes(1);
    });
    const again = await app.say('chat', line('Stop'), { ...opts, busy: 'stop' });

    expect(again.run).toBe(run);
    await expect(app.result('chat', String(run))).resolves.toMatchObject({ text: 'Stopped' });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(model.requests[1]?.messages)).toContain('Interrupted by a new message');
    expect(said(model)).toStrictEqual(['Go', 'Stop']);
  });

  test('interrupts a model that is writing', async () => {
    const model = mockModel(['Changed']);
    const slow = held(model, 0, Promise.withResolvers<boolean>().promise);
    const app = boot(slow);
    begin(app);
    const { run } = await app.say('chat', line('Go'), opts);
    await slow.asked;
    await app.say('chat', line('Other'), { ...opts, busy: 'stop' });

    await expect(app.result('chat', String(run))).resolves.toMatchObject({ text: 'Changed' });
    expect(said(model)).toStrictEqual(['Go', 'Other']);
  });

  test('is handled once, however often it comes', async () => {
    const both = shared();
    const model = mockModel(['One', 'Two']);
    const apps = [boot(model, both), boot(model, both)] as const;
    begin(apps[1]);
    const all = await Promise.all(
      [0, 1, 0, 1].map(async (at) => apps.at(at)?.say('chat', line('Hi'), { ...opts, id: 'm1' })),
    );
    await vi.waitFor(async () => {
      await expect(apps[0].runs()).resolves.toStrictEqual([]);
    });
    const late = await apps[0].say('chat', line('Hi'), { ...opts, id: 'm1' });
    const { run } = await apps[0].say('chat', line('Bye'), { ...opts, id: 'm2' });
    await apps[0].result('chat', String(run));

    expect(new Set(all.map((item) => item?.id))).toStrictEqual(new Set(['m1']));
    expect(late).toStrictEqual({ id: 'm1' });
    expect(said(model)).toStrictEqual(['Hi', 'Bye']);
    expect(model.requests).toHaveLength(2);
  });

  test('is answered together with others that come soon', async () => {
    const model = mockModel(['All']);
    const app = boot(model);
    begin(app);
    const { run } = await app.say('chat', line('a'), { ...opts, delay: 500 });
    await app.say('chat', line('b'), opts);
    await app.say('chat', line('c'), opts);
    await app.result('chat', String(run));

    expect(model.requests).toHaveLength(1);
    expect(said(model)).toStrictEqual(['a', 'b', 'c']);
  });

  test('is never an answer to a question, but waits for one', async () => {
    const model = mockModel([call('sure', 'Really?'), 'Done']);
    const app = boot(model);
    begin(app);
    const { run = '' } = await app.say('chat', line('Go'), opts);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    const next = await app.say('chat', line('yes'), opts);

    expect(next).toMatchObject({ run, question: 'Really?' });
    await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);

    await app.answer(run, 'no');
    await app.result('chat', run);

    expect(JSON.stringify(model.requests[1]?.messages)).toContain('"data":"no"');
    expect(said(model)).toStrictEqual(['Go', 'yes']);
  });

  test.each(['sure', 'nap'])('ends the wait of the tool %s if it should', async (name) => {
    const model = mockModel([call(name, 'Really?'), 'Fine']);
    const app = boot(model);
    begin(app);
    const { run = '' } = await app.say('chat', line('Go'), opts);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    const next = await app.say('chat', line('Forget it'), { ...opts, busy: 'stop' });

    expect(next).toStrictEqual({ id: next.id, run });
    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Fine' });
    expect(said(model)).toStrictEqual(['Go', 'Forget it']);
  });

  test('gets an answer while a call in the background waits for a person', async () => {
    const model = mockModel([call('aside', 'Sure?'), 'Asked', 'Still waiting', 'Done']);
    const app = boot(model);
    begin(app);
    const { run = '' } = await app.say('chat', line('Go'), opts);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    await app.say('chat', line('And now?'), opts);
    await asked(model, 3);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused', question: 'Sure?' }]);

      await app.answer(run, 'yes');
    });

    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Done' });
    expect(said(model, 2)).toStrictEqual(['Go', 'And now?']);
  });

  test('waits if it is for another agent or has another context', async () => {
    const gate = Promise.withResolvers<boolean>();
    const model = mockModel(['1', '2', '3']);
    const slow = held(model, 0, gate.promise);
    const app = boot(slow);
    begin(app);
    await app.say('chat', line('a'), opts);
    await slow.asked;
    await app.say('chat', line('b'), { context: { person: { name: 'Bob' } } });
    await app.say('other', line('c'), { ...opts, busy: 'stop' });
    gate.resolve(true);
    await asked(model, 3);

    expect([0, 1, 2].map((at) => said(model, at))).toStrictEqual([
      ['a'],
      ['a', 'b'],
      ['a', 'b', 'c'],
    ]);
  });

  test('goes on after a run that failed or was stopped', async () => {
    const model = mockModel([call('work', 'a'), 'Again', 'Third']);
    const slow = held(model, 1, Promise.withResolvers<boolean>().promise);
    const app = boot(slow);
    begin(app);
    const { run = '' } = await app.say('chat', line('a'), opts);
    await slow.asked;
    await app.say('chat', line('b'), { ...opts, busy: 'wait' });
    await app.stop(run);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ id: run, status: 'stopped' }]);
    });
    await asked(model, 2);

    expect(said(model)).toStrictEqual(['b']);
    await expect(app.continue('chat', run, opts)).resolves.toMatchObject({ text: 'Third' });
  });
});
