import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ValidationError, createKit, createMemory, createStore, mockModel } from '#src/index';
import { log } from '#test/log';

const { agent, start } = createKit();

describe('notes', () => {
  test('of an agent can be read, corrected and removed', async () => {
    const store = createStore();
    const memory = createMemory({ store, notes: z.object({ city: z.string() }) });
    const model = mockModel([[{ name: 'remember', input: { city: 'Rome' } }], 'Fine', 'Paris']);
    const chat = agent({
      id: 'chat',
      name: 'Chat',
      description: 'Talks',
      instructions: 'Help.',
      model,
      memory,
    });
    const app = start({ agents: { chat }, store, log });
    await app.run('chat', { prompt: 'I live in Rome', thread: 't1', user: 'ada' });
    const noted = await memory.notes.get({ user: 'ada' });
    await memory.notes.set({ user: 'ada' }, { city: 'Paris' });
    await app.run('chat', { prompt: 'Where do I live?', thread: 't2', user: 'ada' });
    await memory.notes.delete({ user: 'ada' });

    expect(noted).toStrictEqual({ city: 'Rome' });
    expect(JSON.stringify(model.requests.at(-1))).toContain('Paris');
    await expect(memory.notes.get({ user: 'ada' })).resolves.toBeUndefined();
    await expect(memory.threads.list({ user: 'ada' })).resolves.toHaveLength(2);
  });

  test('of a person and of a conversation with the same name are apart', async () => {
    const { notes } = createMemory({ store: createStore(), notes: true });
    await notes.set({ user: 'a/b' }, { notes: 'person' });
    await notes.set({ thread: 'a/b' }, { notes: 'talk' });

    await expect(notes.get({ user: 'a/b' })).resolves.toStrictEqual({ notes: 'person' });
    await expect(notes.get({ thread: 'a/b' })).resolves.toStrictEqual({ notes: 'talk' });
  });

  test('of another shape are refused, and so are all without `notes`', async () => {
    const store = createStore();
    const shaped = createMemory({ store, notes: z.object({ city: z.string() }) });
    const none = createMemory({ store });

    await expect(shaped.notes.set({ user: 'ada' }, { city: 1 })).rejects.toThrow(ValidationError);
    await expect(none.notes.set({ user: 'ada' }, { city: 'Rome' })).rejects.toThrow('no notes');
  });
});
