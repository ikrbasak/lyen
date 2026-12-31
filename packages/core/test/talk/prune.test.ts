import { describe, expect, test } from 'vitest';
import { createStore, mockModel, prune } from '#src/index';
import { begin, boot, context, said } from '#test/talk/talk';

const line = { prompt: 'Hi', thread: 't', user: 'ada' };

describe('removing what is old in conversations', () => {
  test('forgets the ids of handled messages, but not of one that waits', async () => {
    const store = createStore();
    const model = mockModel(['One', 'Two']);
    const app = boot(model, { store });
    const { run } = await app.say('chat', line, { context, id: 'a' });
    const worker = begin(app);
    await app.result('chat', String(run));
    await worker.stop();
    const later = await app.say('chat', { ...line, prompt: 'Later' }, { context, id: 'b' });
    await prune({ store, events: { age: 60_000 } });
    const young = await store.list('talk/t/seen/');
    await prune({ store, events: { age: 0 } });
    const left = await store.list('talk/t/seen/');

    expect(young).toHaveLength(2);
    expect(left.map(({ key }) => key)).toStrictEqual(['talk/t/seen/b']);

    await app.say('chat', { ...line, prompt: 'Later' }, { context, id: 'b' });
    begin(app);
    await app.result('chat', String(later.run));

    expect(said(model)).toStrictEqual(['Hi', 'Later']);
  });
});
