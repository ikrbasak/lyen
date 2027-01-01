import { PROTOCOL_VERSION, methods } from '@agentclientprotocol/sdk';
import { mockModel } from '@lyen/core';
import { describe, expect, test } from 'vitest';
import type { Look, ToolCall } from '#src/index';
import { boot, halting, held } from '#test/app';
import { choose, edit } from '#test/editor';
import { dataof } from '#test/raw';

const remove = [{ name: 'remove', input: { path: '/work/a.ts' } }];
const work = [{ name: 'work', input: 'a' }];

function look({ tool, input, data }: ToolCall): Look | undefined {
  return tool === 'work'
    ? {
        title: `Work on ${String(input)}`,
        kind: 'edit',
        files: [{ path: '/work/a.ts', line: 3 }],
        content: [{ path: '/work/a.ts', before: 'a', after: String(data) }],
      }
    : undefined;
}

describe('a server, used by the official client', () => {
  test('describes itself', async () => {
    const { agent } = await edit(boot({ model: mockModel([]) }));
    const about = await agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
    });

    expect(about).toMatchObject({
      protocolVersion: 1,
      agentInfo: { name: 'desk', title: 'Desk', version: '1.0.0' },
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { image: true, audio: false, embeddedContext: true },
        sessionCapabilities: { list: {}, resume: {}, close: {} },
      },
      authMethods: [],
    });
  });

  test('answers, and remembers the conversation of a session only', async () => {
    const model = mockModel(['Hello Ada', 'Ada', 'Nobody']);
    const site = boot({ model });
    site.work();
    const editor = await edit(site);
    const [one, two] = [await editor.open(), await editor.open()];
    const first = await editor.say(one, 'I am Ada');
    await editor.say(one, 'Who am I?');
    await editor.say(two, 'Who am I?');
    const [, same, other] = model.requests.map(({ messages }) => JSON.stringify(messages));

    expect(first).toMatchObject({ stopReason: 'end_turn' });
    expect(editor.said()).toBe('Hello AdaAdaNobody');
    expect(same).toContain('I am Ada');
    expect(other).not.toContain('I am Ada');
  });

  test('streams its text', async () => {
    const gate = Promise.withResolvers<boolean>();
    const site = boot({ model: halting(mockModel(['One two three']), gate.promise) });
    site.work();
    const editor = await edit(site);
    const session = await editor.open();
    const begun = editor.next('agent_message_chunk');
    const turn = editor.say(session, 'Count');
    // The model only goes on once the editor has its first words.
    await begun;
    const early = editor.said();
    gate.resolve(true);
    await turn;

    expect(early).not.toContain('three');
    expect(editor.said()).toBe('One two three');
  });

  test('shows tools at work, as the app wants them to look', async () => {
    const site = boot({
      model: mockModel([[{ name: 'where', input: {} }], work, 'Done']),
      server: {
        look,
      },
    });
    site.work();
    const editor = await edit(site);
    await editor.say(await editor.open('/work/here'), 'Go');
    const shown = editor.updates.filter((item) => item.sessionUpdate.startsWith('tool_call'));

    expect(shown).toMatchObject([
      { sessionUpdate: 'tool_call', title: 'where', kind: 'other', status: 'in_progress' },
      { status: 'completed', content: [{ type: 'content', content: { text: '/work/here' } }] },
      { title: 'Work on a', kind: 'edit', rawInput: 'a', locations: [{ line: 3 }] },
      { status: 'completed', content: [{ type: 'diff', oldText: 'a', newText: 'a' }] },
    ]);
    expect(shown[0]).toHaveProperty('toolCallId', expect.any(String));
    expect(new Set(shown.map((item) => dataof(item).toolCallId)).size).toBe(2);
  });

  test('asks for permission, and goes on in the same turn', async () => {
    const site = boot({ model: mockModel([remove, 'Gone']) });
    site.work();
    const editor = await edit(site);
    const session = await editor.open();
    const { stopReason } = await editor.say(session, 'Delete it');
    const [request] = editor.asked;
    const calls = editor.updates.filter((item) => item.sessionUpdate.startsWith('tool_call'));
    const [call] = calls;

    expect(stopReason).toBe('end_turn');
    expect(editor.said()).toBe('Gone');
    expect(editor.asked).toHaveLength(1);
    expect(request).toMatchObject({
      sessionId: session,
      toolCall: { title: 'Remove: Deletes a file', rawInput: { path: '/work/a.ts' } },
      options: [{ kind: 'allow_once' }, { kind: 'reject_once' }],
    });
    // The same call for the editor, before and after the question.
    expect(call).toMatchObject({ toolCallId: request?.toolCall.toolCallId });
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls)).toContain('removed /work/a.ts');
  });

  test('does nothing that the person rejects', async () => {
    const done: string[] = [];
    const model = mockModel([remove, 'I left it']);
    const site = boot({
      model,
      hook: async (input) => {
        done.push(input);
        return input;
      },
    });
    site.work();
    const editor = await edit(site, choose('reject'));
    const { stopReason } = await editor.say(await editor.open(), 'Delete it');

    expect(stopReason).toBe('end_turn');
    expect(editor.said()).toBe('I left it');
    expect(done).toStrictEqual([]);
  });

  test('takes an error of the editor as a no', async () => {
    const done: string[] = [];
    const site = boot({
      model: mockModel([remove, 'I left it']),
      hook: async (input) => {
        done.push(input);
        return input;
      },
    });
    site.work();
    const editor = await edit(site, async () => {
      throw new Error('No window');
    });
    await editor.say(await editor.open(), 'Delete it');

    expect(editor.said()).toBe('I left it');
    expect(done).toStrictEqual([]);
  });

  test('ends the turn when the person dismisses the question', async () => {
    const model = mockModel([remove, 'Next']);
    const site = boot({ model });
    site.work();
    const editor = await edit(site, choose('cancelled'));
    const session = await editor.open();
    const first = await editor.say(session, 'Delete it');
    const next = await editor.say(session, 'Something else');

    expect(first.stopReason).toBe('cancelled');
    expect(next.stopReason).toBe('end_turn');
    expect(editor.updates).toContainEqual(expect.objectContaining({ status: 'failed' }));
  });

  test('cancels a turn, and tells it only when the tool has stopped', async () => {
    const { hook, begun, ended } = held();
    const site = boot({ model: mockModel([work, 'Next']), hook });
    site.work();
    const editor = await edit(site);
    const sessionId = await editor.open();
    const turn = editor.say(sessionId, 'Work');
    await begun;
    await editor.agent.notify(methods.agent.session.cancel, { sessionId });
    const { stopReason } = await turn;
    await ended;
    const next = await editor.say(sessionId, 'Something else');

    expect(stopReason).toBe('cancelled');
    expect(editor.updates).toContainEqual(expect.objectContaining({ status: 'failed' }));
    expect(next.stopReason).toBe('end_turn');
  });

  test('cancels a turn that waits for permission', async () => {
    const asked = Promise.withResolvers<boolean>();
    const site = boot({ model: mockModel([remove, 'Gone']) });
    site.work();
    const editor = await edit(site, async () => {
      asked.resolve(true);
      return Promise.withResolvers<never>().promise;
    });
    const sessionId = await editor.open();
    const turn = editor.say(sessionId, 'Delete it');
    await asked.promise;
    await editor.agent.notify(methods.agent.session.cancel, { sessionId });

    await expect(turn).resolves.toMatchObject({ stopReason: 'cancelled' });
  });

  test('takes the next message as the answer to a question', async () => {
    const question = { text: 'Which color?' };
    const model = mockModel([[{ name: 'ask', input: question }], 'Blue it is']);
    const site = boot({ model });
    site.work();
    const editor = await edit(site);
    const session = await editor.open();
    const first = await editor.say(session, 'Paint it');
    const before = editor.said();
    await editor.say(session, 'Blue');

    expect(first.stopReason).toBe('end_turn');
    expect(before).toBe('Which color?');
    expect(editor.said()).toBe('Which color?Blue it is');
    expect(JSON.stringify(model.requests[1]?.messages)).toContain('"data":"Blue"');
  });
});
