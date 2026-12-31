import { describe, expectTypeOf, test } from 'vitest';
import { z } from 'zod';
import { createKit, mockModel } from '#src/index';
import type { FileBlock, HostedTool, SourceBlock } from '#src/index';
import { log } from '#test/log';

const { tool, agent, skill, workflow, start } = createKit();
const about = { id: 'chat', name: 'Chat', description: 'Answers' };
const rest = { ...about, model: mockModel([]), instructions: '' };
const web: HostedTool = { kind: 'acme.web_search', args: {}, providers: ['acme'] };
const own = tool({ ...about, input: z.string(), needs: [], run: async () => 1 });

describe('types of tools that the provider runs', () => {
  test('an agent takes them in `hosted`, and its reply has what they found', async () => {
    const chat = agent({ ...rest, hosted: { web } });
    const reply = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expectTypeOf(chat.needs).toEqualTypeOf<readonly never[]>();
    expectTypeOf(reply.sources).toEqualTypeOf<readonly SourceBlock[]>();
    expectTypeOf(reply.files).toEqualTypeOf<readonly FileBlock[]>();
  });

  test('nothing else can run them', () => {
    // @ts-expect-error Lyen cannot run it, so it is no tool of an agent.
    agent({ ...rest, tools: { web } });
    // @ts-expect-error A skill has only tools that Lyen runs.
    skill({ ...about, instructions: '', tools: { web } });
    // @ts-expect-error An app cannot call it.
    start({ tools: { web }, log });
    // @ts-expect-error A workflow cannot call it.
    workflow({ ...about, input: z.string() }).step(web);

    expectTypeOf(web).not.toHaveProperty('run');
  });

  test('a tool that Lyen runs is not one of them', () => {
    // @ts-expect-error The provider cannot run it.
    agent({ ...rest, hosted: { own } });
    // @ts-expect-error They are never approved by us.
    agent({ ...rest, hosted: { web: { ...web, approve: true } } });

    expectTypeOf(own).not.toExtend<HostedTool>();
  });
});
