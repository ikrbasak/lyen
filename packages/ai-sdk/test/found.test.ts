import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { adapt, history, hosted } from '#src/index';
import type { ChatOptions, Source } from '#src/index';
import { fake, finish } from '#test/fake';
import { send } from '#test/ui';
import type { Shown } from '#test/ui';

const { agent, start } = createKit();
const log = pino({ enabled: false });
const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
const web = hosted({ type: 'provider', isProviderExecuted: true, id: 'fake.search', args: {} });
const page = { type: 'source', sourceType: 'url', id: '1', url: 'https://a.test' } as const;
const book = {
  type: 'source',
  sourceType: 'document',
  id: 'f1',
  mediaType: 'text/plain',
  title: 'Book',
  filename: 'book.txt',
} as const;
const parts: LanguageModelV4StreamPart[] = [
  {
    type: 'tool-call',
    toolCallId: 's1',
    toolName: 'web',
    input: '{"query":"May"}',
    providerExecuted: true,
  },
  { type: 'tool-result', toolCallId: 's1', toolName: 'web', result: [1] },
  page,
  { type: 'text-start', id: 't' },
  { type: 'text-delta', id: 't', delta: 'In May' },
  {
    type: 'text-end',
    id: 't',
    citations: [
      { source: { ...page, id: '2', title: 'A' }, startIndex: 0, endIndex: 2 },
      { source: book },
    ],
  },
  {
    type: 'file',
    mediaType: 'image/png',
    data: { type: 'data', data: new Uint8Array([104, 105]) },
  },
  { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'aGk=' } },
  { type: 'file', mediaType: 'video/mp4', data: { type: 'url', url: new URL('gs://b/a.mp4') } },
  finish('stop'),
];
const hello: Shown = { id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] };

function route(...turns: readonly LanguageModelV4StreamPart[][]): {
  run: (messages: unknown) => Source;
  model: ReturnType<typeof fake>;
} {
  const model = fake(...turns);
  const chat = agent({ ...about, model: adapt(model.source), hosted: { web } });
  const app = start({ agents: { chat }, log });
  return {
    model,
    run: (messages) => app.stream('chat', { messages: history(messages) }, { id: 'one' }),
  };
}

async function show(opts?: ChatOptions): Promise<Shown | undefined> {
  return send(hello, { run: route(parts).run, opts });
}

describe('sources and files', () => {
  test('are in the reply, with titles from what the text cites', async () => {
    const { model } = route(parts);
    const chat = agent({ ...about, model: adapt(model.source), hosted: { web } });
    const { sources, files, text } = await start({ agents: { chat }, log }).run('chat', 'Hi');

    expect(text).toBe('In May');
    expect(sources).toStrictEqual([
      { type: 'source', id: '2', url: 'https://a.test', title: 'A', cited: true },
      {
        type: 'source',
        id: 'f1',
        title: 'Book',
        media: 'text/plain',
        name: 'book.txt',
        cited: true,
      },
    ]);
    expect(files).toStrictEqual([
      { type: 'file', media: 'image/png', data: 'aGk=' },
      { type: 'file', media: 'image/png', data: 'aGk=' },
      { type: 'file', media: 'video/mp4', data: 'gs://b/a.mp4' },
    ]);
  });

  test('`useChat` shows them, with the tool that the provider ran', async () => {
    const shown = await show();

    expect(shown?.parts).toMatchObject([
      {
        type: 'tool-web',
        state: 'output-available',
        input: { query: 'May' },
        output: [1],
        providerExecuted: true,
      },
      { type: 'source-url', sourceId: '1', url: 'https://a.test' },
      { type: 'text', text: 'In May' },
      { type: 'source-url', sourceId: '2', title: 'A' },
      { type: 'source-document', sourceId: 'f1', title: 'Book', filename: 'book.txt' },
      { type: 'file', mediaType: 'image/png', url: 'data:image/png;base64,aGk=' },
      { type: 'file', mediaType: 'image/png' },
      { type: 'file', url: 'gs://b/a.mp4' },
    ]);
  });

  test('without tools, sources and files are still shown', async () => {
    const shown = await show({ tools: false });

    expect(shown?.parts).toHaveLength(7);
    expect(shown?.parts[0]).toMatchObject({ type: 'source-url' });
  });

  test('what the browser sends back has files and sources, but no calls of the provider', async () => {
    const shown = await show();
    const messages = [hello, shown, hello];
    const { model, run } = route([{ type: 'text-delta', id: 't', delta: 'Yes' }, finish('stop')]);
    await run(messages).result;

    expect(history([shown])).toStrictEqual([
      {
        role: 'assistant',
        content: [
          { type: 'source', id: '1', url: 'https://a.test' },
          { type: 'text', text: 'In May' },
          { type: 'source', id: '2', url: 'https://a.test', title: 'A' },
          { type: 'source', id: 'f1', title: 'Book', media: 'text/plain', name: 'book.txt' },
          { type: 'file', media: 'image/png', data: 'aGk=' },
          { type: 'file', media: 'image/png', data: 'aGk=' },
        ],
      },
    ]);
    expect(model.doStream.mock.calls[0]?.[0].prompt[1]).toStrictEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'In May' },
        { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'aGk=' } },
        { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'aGk=' } },
      ],
    });
  });
});
