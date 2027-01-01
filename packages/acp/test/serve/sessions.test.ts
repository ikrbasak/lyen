import { methods } from '@agentclientprotocol/sdk';
import { createStore, mockModel } from '@lyen/core';
import type { Store } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import { boot, held } from '#test/app';
import type { Site } from '#test/app';
import { crashed, telling } from '#test/crash';
import { edit } from '#test/editor';
import { dataof, open, say, wire } from '#test/raw';

const { load, resume, list, close } = methods.agent.session;
const work = [{ name: 'work', input: 'a' }];
const ask = [{ name: 'ask', input: 'Which color?' }];
const rest = { cwd: '/work', mcpServers: [] };

// Another process, after the first one is gone.
async function again(store: Store, answers: Parameters<typeof mockModel>[0]): Promise<Site> {
  const site = boot({ model: mockModel(answers), store: await crashed(store) });
  site.work();
  return site;
}

describe('sessions that go on', () => {
  test('shows a session again in another process', async () => {
    const site = boot({ model: mockModel([work, 'Done']) });
    site.work();
    const before = await edit(site);
    const sessionId = await before.open();
    await before.say(sessionId, 'Work');
    const model = mockModel(['Yes']);
    const other = boot({ model, store: await crashed(site.store) });
    other.work();
    const editor = await edit(other);
    await editor.agent.request(load, { ...rest, sessionId });
    const shown = [...editor.updates];
    await editor.say(sessionId, 'Did you?');

    expect(shown).toMatchObject([
      { sessionUpdate: 'user_message_chunk', content: { text: 'Work' } },
      { sessionUpdate: 'tool_call', title: 'work', rawInput: 'a' },
      { sessionUpdate: 'tool_call_update', status: 'completed' },
      { sessionUpdate: 'agent_message_chunk', content: { text: 'Done' } },
    ]);
    expect(JSON.stringify(model.requests)).toContain('Done');
  });

  test('goes on without showing it', async () => {
    const site = boot({ model: mockModel(['Hello Ada']) });
    site.work();
    const before = await edit(site);
    const sessionId = await before.open();
    await before.say(sessionId, 'I am Ada');
    const editor = await edit(await again(site.store, ['Ada']));
    await editor.agent.request(resume, { ...rest, sessionId });

    expect(editor.updates).toStrictEqual([]);
    await expect(editor.say(sessionId, 'Who?')).resolves.toMatchObject({ stopReason: 'end_turn' });
    expect(editor.said()).toBe('Ada');
  });

  test('keeps a question over a crash', async () => {
    const site = boot({ model: mockModel([ask]) });
    site.work();
    const before = await edit(site);
    const sessionId = await before.open();
    await before.say(sessionId, 'Paint it');
    const editor = await edit(await again(site.store, ['Blue it is']));
    await editor.agent.request(load, { ...rest, sessionId });
    const shown = editor.said();
    await editor.say(sessionId, 'Blue');

    expect(shown).toBe('Which color?');
    expect(editor.said()).toBe('Which color?Blue it is');
  });

  test('does not finish what a crash cut off', async () => {
    const { hook, begun } = held();
    const site = boot({ model: mockModel([work]), hook });
    site.work();
    const before = wire(site);
    const sessionId = await open(before);
    before.send(1, 'session/prompt', say(sessionId, 'Work'));
    await begun;
    const store = await crashed(site.store);
    const model = mockModel(['Next']);
    const other = boot({ model, store });
    const editor = await edit(other);
    await editor.agent.request(resume, { ...rest, sessionId });
    other.work();
    await editor.say(sessionId, 'Something else');

    expect(editor.said()).toBe('Next');
    expect(model.requests).toHaveLength(1);
  });

  test('does not begin what no worker had taken before a crash', async () => {
    const { store, saved } = telling(createStore(), 'due/');
    const site = boot({ model: mockModel([]), store });
    const before = wire(site);
    const sessionId = await open(before);
    before.send(1, 'session/prompt', say(sessionId, 'Work'));
    await saved;
    const model = mockModel(['Next']);
    const other = boot({ model, store: await crashed(store) });
    const editor = await edit(other);
    await editor.agent.request(resume, { ...rest, sessionId });
    other.work();
    await editor.say(sessionId, 'Something else');

    expect(editor.said()).toBe('Next');
    expect(model.requests).toHaveLength(1);
  });

  test('lists sessions, newest first, in pages', async () => {
    const site = boot({ model: mockModel(['Hi']) });
    site.work();
    const editor = await edit(site);
    const ids: string[] = [];
    for (let count = 0; count < 51; count += 1) {
      ids.push(await editor.open());
    }
    const [id = ''] = ids;
    const text = `Fix ${'it '.repeat(50)}`;
    const title = text.slice(0, 80);
    await editor.say(id, text);
    const other = await editor.open('/other');
    const first = await editor.agent.request(list, { cwd: '/work' });
    const last = await editor.agent.request(list, {
      cwd: '/work',
      cursor: String(first.nextCursor),
    });
    const all = [...first.sessions, ...last.sessions].map(({ sessionId }) => sessionId);

    expect(first.sessions).toHaveLength(50);
    expect(first.sessions[0]).toMatchObject({ sessionId: id, title });
    expect(last).not.toHaveProperty('nextCursor');
    expect(new Set(all)).toStrictEqual(new Set(ids));
    expect(all).not.toContain(other);
  });

  test('keeps people apart', async () => {
    const site = boot({ model: mockModel(['Hi']) });
    site.work();
    const ada = await edit(site, undefined, { user: 'ada' });
    const sessionId = await ada.open();
    await ada.say(sessionId, 'A secret');
    const bob = await edit(site, undefined, { user: 'bob' });
    const tricky = await edit(site, undefined, { user: 'ada/../bob' });

    await expect(bob.agent.request(list, {})).resolves.toStrictEqual({ sessions: [] });
    await expect(tricky.agent.request(list, {})).resolves.toStrictEqual({ sessions: [] });
    await expect(bob.agent.request(load, { ...rest, sessionId })).rejects.toMatchObject({
      code: -32_002,
    });
    await expect(bob.say(sessionId, 'Tell me')).rejects.toMatchObject({ code: -32_002 });
  });

  test('wants the folder of the session', async () => {
    const editor = await edit(boot({ model: mockModel([]) }));
    const sessionId = await editor.open();
    await editor.agent.request(close, { sessionId });

    await expect(
      editor.agent.request(load, { cwd: '/other', mcpServers: [], sessionId }),
    ).rejects.toMatchObject({ code: -32_602 });
  });

  test('gives the context the folder and the servers', async () => {
    const seen: unknown[] = [];
    const site = boot({
      model: mockModel(['Hi']),
      server: {
        context: ({ cwd, servers }) => {
          seen.push(...servers);
          return { folder: cwd };
        },
      },
    });
    site.work();
    const peer = wire(site);
    await peer.call('initialize');
    const mcp = { name: 'docs', command: '/bin/docs', args: [], env: [] };
    const { result } = await peer.call('session/new', { cwd: '/work', mcpServers: [mcp, 1] });
    await peer.call('session/prompt', say(String(dataof(result).sessionId), 'Hi'));

    expect(seen).toStrictEqual([mcp]);
  });
});
