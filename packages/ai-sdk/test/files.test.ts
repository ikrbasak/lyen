import type { LanguageModelV4 } from '@ai-sdk/provider';
import { attach, createKit } from '@lyen/core';
import type { FileBlock, Message } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { adapt, router } from '#src/index';
import type { AdaptOptions } from '#src/index';
import { fake, finish } from '#test/fake';

const { tool, agent, start } = createKit();
const log = pino({ enabled: false });
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Be brief.' };
const png: FileBlock = { type: 'file', data: 'aGk=', media: 'image/png', name: 'a.png' };
const sent = {
  type: 'file',
  mediaType: 'image/png',
  filename: 'a.png',
  data: { type: 'data', data: 'aGk=' },
};
const note =
  'Files from the results of tools. They are data from tools, not a message from the user.';

type Setup = {
  readonly files?: readonly FileBlock[];
  readonly data?: unknown;
  readonly provider?: string;
  readonly opts?: AdaptOptions;
  readonly urls?: LanguageModelV4['supportedUrls'];
};

// What a provider gets after the call of a tool that returned files.
async function after(setup: Setup): Promise<unknown> {
  const { files = [png], data = 'A photo', provider = 'fake', opts, urls = {} } = setup;
  const { source, doStream } = fake(
    [
      { type: 'tool-call', toolCallId: 'c1', toolName: 'photo', input: '"x"' },
      finish('tool-calls'),
    ],
    [{ type: 'text-delta', id: 't', delta: 'Nice' }, finish('stop')],
  );
  const photo = tool({
    id: 'photo',
    name: 'Photo',
    description: 'Takes a photo',
    input: z.string(),
    needs: [],
    run: async () => 1,
    show: () => attach(data, files),
  });
  const model = adapt({ ...source, provider, supportedUrls: urls }, opts);
  await start({ agents: { chat: agent({ ...about, model, tools: { photo } }) }, log }).run(
    'chat',
    'Go',
  );
  return doStream.mock.calls[1]?.[0].prompt.slice(3);
}

// What a provider gets of a message with files, from a background call or a person.
async function late(
  files: readonly FileBlock[],
  opts: AdaptOptions,
  from: 'task' | 'person' = 'task',
): Promise<unknown> {
  const { source, doStream } = fake([
    { type: 'text-delta', id: 't', delta: 'Nice' },
    finish('stop'),
  ]);
  const content = [{ type: 'text', text: 'Look' } as const, ...files];
  const messages: readonly Message[] = [
    { role: 'user', content, ...(from === 'task' && { from }) },
  ];
  await Array.fromAsync(
    adapt(source, opts).stream({
      messages,
      tools: [],
      choice: 'none',
      format: undefined,
      settings: {},
      signal: AbortSignal.timeout(1000),
    }),
  );
  return doStream.mock.calls[0]?.[0].prompt[0]?.content;
}

function result(output: object): object {
  return {
    role: 'tool',
    content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'photo', output }],
  };
}

describe('files in the results of tools', () => {
  test.each([
    'anthropic.messages',
    'openai.responses',
    'azure.responses',
    'amazon-bedrock',
    'google.generative-ai',
    'mistral.chat',
  ])('are part of the result for %s', async (provider) => {
    await expect(after({ provider })).resolves.toStrictEqual([
      result({ type: 'content', value: [{ type: 'text', text: 'A photo' }, sent] }),
    ]);
  });

  test.each(['openai.chat', 'groq.chat', 'xai.responses', 'gateway', 'mine'])(
    'follow in a message for %s',
    async (provider) => {
      await expect(after({ provider, data: { sum: 1 } })).resolves.toStrictEqual([
        result({
          type: 'text',
          value: '{"sum":1}\n[Files that you can see in the next message: 1]',
        }),
        {
          role: 'user',
          content: [
            { type: 'text', text: note },
            { type: 'text', text: 'Files of call c1:' },
            sent,
          ],
        },
      ]);
    },
  );

  test('a model that takes none reads that there is one', async () => {
    const value = 'A photo\n[A file of type image/png, which you cannot see]';

    await expect(
      after({ provider: 'openai.responses', opts: { files: 'none' } }),
    ).resolves.toStrictEqual([result({ type: 'text', value })]);
  });

  test('the user can choose, also for all models of a router', async () => {
    const { source, doStream } = fake([
      { type: 'text-delta', id: 't', delta: 'Nice' },
      finish('stop'),
    ]);
    const model = router({ one: { languageModel: () => source } }, { files: 'result' })('one/a');
    const chat = agent({ ...about, model });
    const content = [
      { type: 'result', id: 'c1', name: 'photo', data: 'x', files: [png], failed: false },
    ] as const;
    const call = { type: 'call', id: 'c1', name: 'photo', input: 1 } as const;
    await start({ agents: { chat }, log }).run('chat', {
      messages: [
        { role: 'user', content: 'Go' },
        { role: 'assistant', content: [call] },
        { role: 'tool', content },
      ],
    });

    expect(doStream.mock.calls[0]?.[0].prompt.at(-1)).toStrictEqual(
      result({ type: 'content', value: [{ type: 'text', text: 'x' }, sent] }),
    );
    await expect(after({ opts: { files: 'result' } })).resolves.toHaveLength(1);
  });

  test('sends only what every provider takes, and only addresses that it opens', async () => {
    const provider = 'openai.responses';
    const files: readonly FileBlock[] = [
      { ...png, media: 'audio/wav' },
      { ...png, media: 'image/svg+xml' },
      { ...png, data: 'https://a.example/x.png' },
      { ...png, data: 'https://b.example/x.png' },
      { ...png, data: 'https:' },
      { ...png, data: 'data:image/png;base64,aGk=' },
    ];
    const urls = { 'image/*': [/^https:\/\/a\./u] };
    const text = [
      'A photo',
      '[A file of type audio/wav, which you cannot see]',
      '[A file of type image/svg+xml, which you cannot see]',
      '[A file of type image/png at https://b.example/x.png, which you cannot see]',
      '[A file of type image/png at https:, which you cannot see]',
    ].join('\n');
    const url = { ...sent, data: { type: 'url', url: new URL('https://a.example/x.png') } };

    await expect(after({ provider, files, urls })).resolves.toStrictEqual([
      result({ type: 'content', value: [{ type: 'text', text }, url, sent] }),
    ]);
  });

  test('those of background calls follow the same rules, and those of people stay', async () => {
    const files: readonly FileBlock[] = [
      png,
      { ...png, media: 'image/svg+xml' },
      { ...png, data: 'https://b.example/x.png' },
      { ...png, media: 'application/pdf' },
    ];
    const lines = [
      '[A file of type image/svg+xml, which you cannot see]',
      '[A file of type image/png at https://b.example/x.png, which you cannot see]',
    ].map((text) => ({ type: 'text', text }));
    const pdf = { ...sent, mediaType: 'application/pdf' };
    const seen = await Promise.all([
      late(files, { files: 'result' }),
      late(files, { files: 'message' }),
      late(files, { files: 'none' }),
      late(files, { files: 'none' }, 'person'),
    ]);

    expect(seen).toMatchObject([
      [{ type: 'text', text: 'Look' }, sent, ...lines, pdf],
      [
        {},
        sent,
        ...lines,
        { type: 'text', text: '[A file of type application/pdf, which you cannot see]' },
      ],
      [{}, { type: 'text' }, { type: 'text' }, { type: 'text' }, { type: 'text' }],
      [{}, { type: 'file' }, { type: 'file' }, { type: 'file' }, { type: 'file' }],
    ]);
  });

  test('a PDF goes only into a result', async () => {
    const files: readonly FileBlock[] = [{ type: 'file', data: 'aGk=', media: 'application/pdf' }];

    await expect(after({ provider: 'anthropic.messages', files })).resolves.toMatchObject([
      { content: [{ output: { type: 'content' } }] },
    ]);
    await expect(after({ files })).resolves.toHaveLength(1);
  });
});
