import { describe, expect, test, vi } from 'vitest';
import {
  FailedError,
  ValidationError,
  createKit,
  createMemory,
  createStore,
  mockModel,
  visible,
} from '#src/index';
import type { Guard } from '#src/index';
import { log } from '#test/log';
import { begin, boot, context, held, said } from '#test/talk/talk';

const { agent, guard, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Chats', instructions: '' };
const opts = { context };
const line = { prompt: 'Go', thread: 't' };

const polite: Guard<object, never> = guard({
  id: 'polite',
  name: 'Polite',
  description: 'Refuses rude words',
  on: ['input'],
  needs: [],
  check: ({ text }) => (text.includes('rude') ? { block: 'Rude' } : undefined),
});

describe('the rules of a conversation', () => {
  test('a message that a guard refuses does not end the run at work', async () => {
    const gate = Promise.withResolvers<boolean>();
    const model = mockModel(['Hm', 'Answer', 'Later']);
    const slow = held(model, 0, gate.promise);
    const memory = createMemory({ store: createStore() });
    const chat = agent({ ...about, model: slow, memory, guards: [visible(), polite] });
    const app = start({ agents: { chat }, log });
    begin(app);
    const { run = '' } = await app.say('chat', { ...line, prompt: 'Fine' });
    await slow.asked;
    await app.say('chat', { ...line, prompt: 'rude' });
    gate.resolve(true);

    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Hm' });

    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'failed' }]);
    });
    const next = await app.say('chat', { ...line, prompt: 'Sorry' });

    await expect(app.result('chat', String(next.run))).resolves.toMatchObject({ text: 'Answer' });
    expect(said(model)).toStrictEqual(['Fine', 'Sorry']);
  });

  test('a run that a person must approve reads messages only once it may begin', async () => {
    const model = mockModel(['Ok']);
    const app = boot(model, { approve: true });
    begin(app);
    const { run = '' } = await app.say('chat', line, opts);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    const next = await app.say('chat', { ...line, prompt: 'Stop' }, { ...opts, busy: 'stop' });

    expect(next).toMatchObject({ run, question: { type: 'approval' } });

    await app.answer(run, true);

    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Ok' });
    expect(said(model)).toStrictEqual(['Go', 'Stop']);
  });

  test('a message is interrupted across processes without events', async () => {
    const store = createStore();
    const model = mockModel(['Changed']);
    const slow = held(model, 0, Promise.withResolvers<boolean>().promise);
    begin(boot(slow, { store }));
    const app = boot(slow, { store });
    const { run = '' } = await app.say('chat', line, opts);
    await slow.asked;
    await app.say('chat', { ...line, prompt: 'Other' }, { ...opts, busy: 'stop' });

    await expect(app.result('chat', run)).resolves.toMatchObject({ text: 'Changed' });
  });

  test('a run that is gone on with here reads messages too', async () => {
    const model = mockModel([[{ name: 'sure', input: 'Really?' }], 'Done']);
    const app = boot(model);
    const worker = begin(app);
    const { run = '' } = await app.say('chat', line, opts);
    await vi.waitFor(async () => {
      await expect(app.runs()).resolves.toMatchObject([{ status: 'paused' }]);
    });
    await worker.stop();
    await app.say('chat', { ...line, prompt: 'And?' }, opts);

    await expect(app.resume('chat', run, 'yes', opts)).resolves.toMatchObject({ text: 'Done' });
    expect(said(model)).toStrictEqual(['Go', 'And?']);
  });

  test('a run that is over cannot go on while another one is active', async () => {
    const app = boot(mockModel([]));
    const first = await app.say('chat', { ...line, prompt: 'a' }, opts);
    await app.stop(String(first.run));
    const second = await app.say('chat', { ...line, prompt: 'b' }, opts);

    expect(second.run).not.toBe(first.run);
    await expect(app.continue('chat', String(first.run), opts)).rejects.toThrow(
      `Run ${second.run} is still running`,
    );
  });

  test('wrong input is refused, and nothing is saved', async () => {
    const store = createStore();
    const app = boot(mockModel([]), { store });
    const forgetful = start({
      agents: { chat: agent({ ...about, model: mockModel([]) }) },
      log,
    });

    await expect(app.say('chat', { ...line, thread: '' }, opts)).rejects.toThrow(ValidationError);
    await expect(forgetful.say('chat', line)).rejects.toThrow('needs a memory');
    await expect(store.list('')).resolves.toStrictEqual([]);
  });

  test('a run that fails for good makes room for the next one', async () => {
    const app = boot({
      id: 'broken',
      stream: () => {
        throw Object.assign(new Error('Wrong key'), { isRetryable: false });
      },
    });
    begin(app);
    const first = await app.say('chat', line, opts);

    await expect(app.result('chat', String(first.run))).rejects.toThrow(FailedError);

    const second = await app.say('chat', line, opts);

    expect(second.run).not.toBe(first.run);
  });
});
