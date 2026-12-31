import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { createKit, createMemory, createStore } from '@lyen/core';
import type { Guard } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { adapt, hosted } from '#src/index';
import type { ProviderTool } from '#src/index';
import { fake, finish } from '#test/fake';
import type { Fake } from '#test/fake';

const { tool, agent, guard, start } = createKit();
const log = pino({ enabled: false });
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
const search: ProviderTool = {
  type: 'provider',
  isProviderExecuted: true,
  id: 'openai.web_search',
  args: { searchContextSize: 'low' },
};
const web = hosted(search);
const own = tool({
  id: 'own',
  name: 'Own',
  description: 'Runs here',
  input: z.object({}),
  needs: [],
  run: async () => 'mine',
});

const mark = { openai: { itemId: 'ws1' } };
const called: LanguageModelV4StreamPart = {
  type: 'tool-call',
  toolCallId: 's1',
  toolName: 'web',
  input: '{}',
  providerExecuted: true,
  providerMetadata: mark,
};
const result = { action: { query: 'May' } };
const found: LanguageModelV4StreamPart = {
  type: 'tool-result',
  toolCallId: 's1',
  toolName: 'web',
  result,
  providerMetadata: mark,
};
const said: LanguageModelV4StreamPart = { type: 'text-delta', id: 't', delta: 'In May' };
const mine: LanguageModelV4StreamPart = {
  type: 'tool-call',
  toolCallId: 'o1',
  toolName: 'own',
  input: '{}',
};
const sent = [
  {
    type: 'tool-call',
    toolCallId: 's1',
    toolName: 'web',
    input: {},
    providerExecuted: true,
    providerOptions: mark,
  },
  {
    type: 'tool-result',
    toolCallId: 's1',
    toolName: 'web',
    output: { type: 'json', value: result },
    providerOptions: mark,
  },
];
const text = { type: 'text', text: 'In May' };

function from(provider: string, model: Fake, modelId = 'one'): Fake {
  Object.assign(model.source, { provider, modelId });
  return model;
}

function openai(...turns: readonly LanguageModelV4StreamPart[][]): Fake {
  return from('openai.responses', fake(...turns));
}

function asked({ doStream }: Fake, at = 0): LanguageModelV4CallOptions | undefined {
  return doStream.mock.calls[at]?.[0];
}

// What a provider gets for the answer of a model in the turn before.
async function replay(
  first: Fake,
  second: Fake,
  guards: readonly Guard<Record<never, never>, never>[] = [],
): Promise<unknown> {
  const memory = createMemory({ store: createStore() });
  const base = { ...about, memory, hosted: { web }, guards };
  const one = agent({ ...base, model: adapt(first.source) });
  await start({ agents: { chat: one }, log }).run('chat', { prompt: 'When?', thread: 't' });
  const two = agent({ ...base, model: adapt(second.source) });
  await start({ agents: { chat: two }, log }).run('chat', { prompt: 'Sure?', thread: 't' });
  return asked(second)?.prompt.slice(1, -1);
}

function done(): LanguageModelV4StreamPart[] {
  return [said, finish('stop')];
}

describe('tools that a provider runs', () => {
  test('are offered, and come back to the provider in the next step', async () => {
    const model = openai([called, found, mine, finish('tool-calls')], done());
    const chat = agent({ ...about, model: adapt(model.source), tools: { own }, hosted: { web } });
    await start({ agents: { chat }, log }).run('chat', 'When?');

    expect(asked(model)?.tools).toMatchObject([
      { type: 'function', name: 'own' },
      {
        type: 'provider',
        id: 'openai.web_search',
        name: 'web',
        args: { searchContextSize: 'low' },
      },
    ]);
    expect(asked(model, 1)?.prompt.slice(1)).toMatchObject([
      { role: 'assistant', content: [...sent, { toolCallId: 'o1' }] },
      { role: 'tool', content: [{ toolCallId: 'o1' }] },
    ]);
  });

  test('come back in the next turn, but only to the provider that ran them', async () => {
    const first = [called, found, said, finish('stop')];

    await expect(replay(openai(first), openai(done()))).resolves.toStrictEqual([
      { role: 'assistant', content: [...sent, text] },
    ]);
    await expect(
      replay(openai(first), from('anthropic.messages', fake(done()))),
    ).resolves.toStrictEqual([{ role: 'assistant', content: [text] }]);
  });

  test('two vendors behind one gateway do not get what the other ran', async () => {
    const first = from('gateway', fake([called, found, finish('stop')]), 'openai/gpt-5');
    const second = from('gateway', fake(done()), 'anthropic/claude-sonnet-5-6');

    // Nothing is left of the answer, and providers refuse an empty message.
    await expect(replay(first, second)).resolves.toStrictEqual([]);
  });

  test('a call without a result, or with one that a guard changed, does not come back', async () => {
    const hide = guard({
      id: 'hide',
      name: 'Hide',
      description: 'Hides words',
      on: ['result'],
      needs: [],
      check: () => ({ text: 'hidden' }),
    });
    const rest = [{ role: 'assistant', content: [text] }];

    await expect(replay(openai([called, ...done()]), openai(done()))).resolves.toStrictEqual(rest);
    await expect(
      replay(openai([called, found, ...done()]), openai(done()), [hide]),
    ).resolves.toStrictEqual(rest);
  });

  test('a turn that waits for a late result goes on with its open call', async () => {
    const model = openai([called, finish('stop')], [found, ...done()]);
    const late = hosted({ ...search, supportsDeferredResults: true });
    const chat = agent({ ...about, model: adapt(model.source), hosted: { web: late } });
    const reply = await start({ agents: { chat }, log }).run('chat', 'When?');

    expect(asked(model, 1)?.prompt.at(-1)).toStrictEqual({ role: 'assistant', content: [sent[0]] });
    expect(reply.text).toBe('In May');
  });

  test('a model of another provider works without them', async () => {
    const model = from('anthropic.messages', fake(done(), done()));
    const chat = agent({
      ...about,
      model: adapt(model.source),
      hosted: { web },
      plan: () => ({ choice: { tool: 'web' } }),
    });
    const both = agent({
      ...about,
      id: 'both',
      model: adapt(model.source),
      tools: { own },
      hosted: { web },
      plan: () => ({ choice: { tool: 'web' } }),
    });
    const app = start({ agents: { chat, both }, log });
    await app.run('chat', 'When?');
    await app.run('both', 'When?');

    expect(asked(model)).not.toHaveProperty('tools');
    expect(asked(model, 1)).toMatchObject({
      tools: [{ name: 'own' }],
      toolChoice: { type: 'auto' },
    });
  });

  test.each([
    ['azure.responses', 'my-gpt', {}],
    ['gateway', 'openai/gpt-5', {}],
    ['mine.responses', 'gpt-5', { providers: ['mine'] }],
  ])('%s with the model %s can run a tool of OpenAI', async (provider, id, opts) => {
    const model = from(provider, fake(done()), id);
    const chat = agent({
      ...about,
      model: adapt(model.source),
      hosted: { web: hosted(search, opts) },
    });
    await start({ agents: { chat }, log }).run('chat', 'When?');

    expect(asked(model)?.tools).toHaveLength(1);
  });

  test('previews are left out, a failure is marked, and an approval is an error', async () => {
    const preview: LanguageModelV4StreamPart = { ...found, preliminary: true };
    const failure: LanguageModelV4StreamPart = { ...found, result: 'busy', isError: true };
    const model = openai([called, preview, failure, mine, finish('tool-calls')], done());
    const chat = agent({ ...about, model: adapt(model.source), tools: { own }, hosted: { web } });
    await start({ agents: { chat }, log }).run('chat', 'When?');
    const asks = openai([{ type: 'tool-approval-request', approvalId: 'a', toolCallId: 's1' }]);
    const other = agent({ ...about, model: adapt(asks.source), hosted: { web } });

    expect(asked(model, 1)?.prompt[1]?.content).toMatchObject([
      { toolCallId: 's1' },
      { toolCallId: 's1', output: { type: 'error-json', value: 'busy' } },
      { toolCallId: 'o1' },
    ]);
    await expect(start({ agents: { chat: other }, log }).run('chat', 'Hi')).rejects.toThrow(
      'approval',
    );
  });
});
