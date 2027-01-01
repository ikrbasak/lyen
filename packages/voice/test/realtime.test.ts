import type { Message, ModelRequest } from '@lyen/core';
import { serveVoice } from '@lyen/providers';
import type { Session, VoiceScript } from '@lyen/providers';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { realtime } from '#src/index';
import type { LiveEvent, LivePart, LiveSession, RealtimeOptions } from '#src/index';
import { hearing } from '#src/realtime/hear';
import { known } from '#src/realtime/known';

type Line = { readonly live: LiveSession; readonly server: Session; readonly events: LiveEvent[] };

async function open(script: VoiceScript, more: Partial<RealtimeOptions> = {}): Promise<Line> {
  const server = await serveVoice(script);
  onTestFinished(server.close);
  const url = `${server.url.replace('http', 'ws')}/v1/realtime`;
  const events: LiveEvent[] = [];
  const live = await realtime({ key: 'test', model: 'gpt-realtime-2.1', url, ...more }).open({
    signal: new AbortController().signal,
    on: (event) => {
      events.push(event);
    },
  });
  const [session] = server.sessions;
  if (!session) {
    throw new Error('There is no session');
  }
  return { live, server: session, events };
}

const user = { role: 'user', content: 'Hi' } as const;

function request(more: Partial<ModelRequest> = {}): ModelRequest {
  const { signal } = new AbortController();
  return {
    messages: [user],
    tools: [],
    choice: 'auto',
    format: undefined,
    settings: {},
    signal,
    ...more,
  };
}

async function read(parts: AsyncIterable<LivePart>): Promise<readonly LivePart[]> {
  return Array.fromAsync(parts);
}

const pay = { name: 'pay', description: 'Pays', input: { type: 'object', properties: {} } };

describe('the realtime API of OpenAI', () => {
  test('never answers by itself, and gets its settings once', async () => {
    const { server, live, events } = await open(
      { hears: ['Hi'] },
      { voice: 'marin', ear: 'gpt-transcribe', languages: ['en'], pause: 700, threshold: 0.8 },
    );
    live.send(Buffer.alloc(4800, 1));
    live.send(Buffer.alloc(4800));

    await expect
      .poll(() => events)
      .toStrictEqual([{ type: 'speech' }, { type: 'said', text: 'Hi' }]);

    expect(server.sent[0]).toMatchObject({
      type: 'session.update',
      session: {
        audio: {
          input: {
            transcription: { model: 'gpt-transcribe', languages: ['en'] },
            turn_detection: {
              type: 'server_vad',
              create_response: false,
              interrupt_response: false,
              silence_duration_ms: 700,
              threshold: 0.8,
            },
          },
          output: { voice: 'marin' },
        },
      },
    });
    expect(server.sent.filter(({ type }) => type === 'response.create')).toStrictEqual([]);
    expect(server.refused).toStrictEqual([]);
  });

  test('gets the instructions, the tools and the limits with each answer', async () => {
    const { server, live } = await open({ answers: [{ say: 'Hi.' }] });
    const parts = await read(
      live.answer(
        request({
          messages: [
            { role: 'system', content: 'Be kind.' },
            { role: 'system', content: 'Be short.' },
            user,
          ],
          tools: [pay],
          choice: { tool: 'pay' },
          settings: { tokens: 9000, reasoning: 'none' },
        }),
      ),
    );

    expect(server.sent.at(-1)).toMatchObject({
      response: {
        output_modalities: ['audio'],
        instructions: 'Be kind.\n\nBe short.',
        tools: [{ type: 'function', name: 'pay', description: 'Pays', parameters: pay.input }],
        tool_choice: { type: 'function', name: 'pay' },
        max_output_tokens: 4096,
        reasoning: { effort: 'minimal' },
      },
    });
    expect(parts).toMatchObject([
      { type: 'text', text: 'Hi.' },
      { type: 'sound', media: 'audio/pcm;rate=24000', ms: 100 },
      { type: 'finish', reason: 'stop', usage: { input: 20, output: 10, cached: 5 } },
    ]);
    expect(server.refused).toStrictEqual([]);
  });

  test('gets a conversation with other models, and then only what is new', async () => {
    const { server, live } = await open({ answers: [{ say: 'One.' }, { say: 'Two.' }] });
    const id = `toolu_${'x'.repeat(40)}`;
    const photo = { type: 'file', data: 'aGk=', media: 'image/png', name: 'cat.png' } as const;
    const messages: readonly Message[] = [
      { role: 'user', content: [{ type: 'text', text: 'Look' }, photo] },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'Hm' },
          { type: 'text', text: 'I see.' },
          { type: 'call', id, name: 'pay', input: { amount: 1 } },
        ],
      },
      {
        role: 'tool',
        content: [{ type: 'result', id, name: 'pay', data: { ok: 1 }, failed: false }],
      },
      user,
    ];
    await read(live.answer(request({ messages })));
    const before = server.sent.length;
    const answer = { role: 'assistant', content: [{ type: 'text', text: 'One.' }] } as const;
    await read(live.answer(request({ messages: [...messages.slice(1), answer, user] })));

    expect(server.refused).toStrictEqual([]);
    expect(server.items.map(({ kind }) => kind)).toStrictEqual([
      'assistant',
      'function_call',
      'function_call_output',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(server.sent.slice(before).map(({ type }) => type)).toStrictEqual([
      'conversation.item.delete',
      'conversation.item.create',
      'response.create',
    ]);
    expect(JSON.stringify(server.sent)).toContain(
      String.raw`Look\\n[A file that cannot be shown in a call: cat.png]`.replace(
        String.raw`\\`,
        '\\',
      ),
    );
  });

  test('hears two messages in one answer, and knows both of them later', async () => {
    const { server, live } = await open({
      answers: [{ first: 'One moment.', say: 'It is paid.' }, { say: 'Bye.' }],
    });
    const parts = await read(live.answer(request()));
    const before = server.sent.length;
    const content = [
      { type: 'text', text: 'One moment.' },
      { type: 'text', text: 'It is paid.' },
    ] as const;
    await read(live.answer(request({ messages: [user, { role: 'assistant', content }, user] })));

    expect(parts.filter(({ type }) => type === 'text')).toMatchObject([
      { text: 'One ' },
      { text: 'moment.' },
      { text: 'It ' },
      { text: 'is ' },
      { text: 'paid.' },
    ]);
    // Only the new message and the question for an answer.
    expect(server.sent.slice(before).map(({ type }) => type)).toStrictEqual([
      'conversation.item.create',
      'response.create',
    ]);
    expect(server.refused).toStrictEqual([]);
  });

  test('gives one answer after the other, also when one is stopped', async () => {
    const { server, live } = await open({
      answers: [{ say: 'One two', hold: 1 }, { say: 'Three.' }],
    });
    const stop = new AbortController();
    const first = read(live.answer(request({ signal: stop.signal })));
    const second = read(live.answer(request()));
    await server.until('response.create');
    stop.abort(new Error('Enough'));

    await expect(first).rejects.toThrow('Enough');
    await expect(second).resolves.toMatchObject([{ text: 'Three.' }, {}, { type: 'finish' }]);
    expect(server.items.map(({ text }) => text)).toStrictEqual(['Hi', 'Three.']);
    expect(server.refused).toStrictEqual([]);
  });

  test('tells why there is no answer, and can still give the next one', async () => {
    const { live } = await open({ answers: [{ say: 'No.' }, { say: 'No.' }, { say: 'Hi.' }] });
    const call = { type: 'call', id: 'c1', name: 'no such name', input: {} } as const;
    const broken = request({ messages: [user, { role: 'assistant', content: [call] }] });

    await expect(read(live.answer(broken))).rejects.toThrow(/item.name/u);
    await expect(read(live.answer(broken))).rejects.toThrow(/item.name/u);
    await expect(read(live.answer(request()))).resolves.toMatchObject([{ text: 'Hi.' }, {}, {}]);
    expect(() => live.answer(request({ format: {} }))).toThrow('cannot give structured answers');
  });

  test('takes sound that is cut in the middle of a sample', async () => {
    const { server, live } = await open({});
    live.send(Buffer.from([1]));
    live.send(Buffer.from([2, 3]));
    live.send(Buffer.from([4]));
    await server.until('input_audio_buffer.append', 2);

    expect(server.sent.slice(1).map(({ audio }) => audio)).toStrictEqual(['AQI=', 'AwQ=']);
    expect(server.refused).toStrictEqual([]);
  });

  test('tells a wrong setting, and stops waiting when it is told to', async () => {
    await expect(open({}, { url: 'ws://127.0.0.1:1' })).rejects.toThrow('is lost');

    const stop = new AbortController();
    const server = await serveVoice();
    onTestFinished(server.close);
    const url = server.url.replace('http', 'ws');
    const live = realtime({ key: 'test', model: 'm', url: `${url}/v1/realtime` });
    const opened = live.open({ signal: stop.signal, on: vi.fn<() => void>() });
    stop.abort(new Error('Hung up'));

    await expect(opened).rejects.toThrow('Hung up');
  });

  test('tells what was said in order, even if it is written down in another one', () => {
    const events: LiveEvent[] = [];
    const take = hearing(known(vi.fn<() => void>()), (event) => {
      events.push(event);
    });
    const type = 'conversation.item.input_audio_transcription.completed';
    take({ type: 'input_audio_buffer.committed', item_id: 'a' });
    take({ type: 'input_audio_buffer.committed', item_id: 'b' });
    take({ type, item_id: 'b', transcript: 'Two' });

    expect(events).toStrictEqual([]);

    take({ type, item_id: 'a', transcript: 'One' });

    expect(events).toStrictEqual([
      { type: 'said', text: 'One' },
      { type: 'said', text: 'Two' },
    ]);
  });
});
