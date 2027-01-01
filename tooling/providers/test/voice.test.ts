import { once } from 'node:events';
import { describe, expect, onTestFinished, test } from 'vitest';
import { isjson, serveVoice } from '#src/index';
import type { Json, VoiceScript, VoiceServer } from '#src/index';

const key = { authorization: 'Bearer test' };
const loud = Buffer.alloc(4800, 1).toString('base64');
const quiet = Buffer.alloc(4800).toString('base64');

async function start(script?: VoiceScript): Promise<VoiceServer> {
  const server = await serveVoice(script);
  onTestFinished(server.close);
  return server;
}

async function closed(socket: WebSocket): Promise<never> {
  await once(socket, 'close');
  throw new Error('The server closed the connection');
}

function kindof(data: unknown): unknown {
  const event: unknown = JSON.parse(String(data));
  return isjson(event) ? event.type : undefined;
}

async function open(server: VoiceServer, query = 'model=gpt-realtime-2.1'): Promise<WebSocket> {
  const url = `${server.url.replace('http', 'ws')}/v1/realtime?${query}`;
  const socket = new WebSocket(url, { headers: key });
  await Promise.race([once(socket, 'open'), closed(socket)]);
  return socket;
}

// What the server says to one wrong message.
async function wrong(event: Json): Promise<readonly string[]> {
  const server = await start({ answers: [] });
  const socket = await open(server);
  socket.send(JSON.stringify(event));
  await server.sessions[0]?.until(String(event.type));
  return server.refused();
}

const item = { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Hi' }] };
const create = 'conversation.item.create';

describe('the sound of OpenAI on this machine', () => {
  test.each([
    ['another event', { type: 'session.start' }, /Invalid value for 'type'/u],
    ['a session of no kind', { type: 'session.update', session: {} }, /session.type/u],
    [
      'an unknown setting',
      { type: 'session.update', session: { type: 'realtime', voice: 'marin' } },
      /Unknown parameter: 'session.voice'/u,
    ],
    ['half a sample', { type: 'input_audio_buffer.append', audio: 'YQ==' }, /whole samples/u],
    ['no sound', { type: 'input_audio_buffer.append', audio: '' }, /base64/u],
    ['a turn without sound', { type: 'input_audio_buffer.commit' }, /buffer too small/u],
    [
      'text of the model as input',
      { type: create, item: { ...item, role: 'assistant' } },
      /Invalid value: 'input_text'/u,
    ],
    ['an unknown place', { type: create, previous_item_id: 'x', item }, /does not exist/u],
    [
      'a result without its call',
      { type: create, item: { type: 'function_call_output', call_id: 'c1', output: '1' } },
      /Tool call ID 'c1' not found/u,
    ],
    [
      'an id that is too long',
      { type: create, item: { ...item, id: 'x'.repeat(33) } },
      /Invalid 'item.id'/u,
    ],
    ['deleting what is not there', { type: 'conversation.item.delete', item_id: 'x' }, /exist/u],
    ['cancelling nothing', { type: 'response.cancel' }, /no active response/u],
    [
      'text and sound at once',
      { type: 'response.create', response: { output_modalities: ['text', 'audio'] } },
      /Invalid modalities/u,
    ],
  ])('a session refuses %s', async (_name, event, message) => {
    await expect(wrong(event)).resolves.toStrictEqual([expect.stringMatching(message)]);
  });

  test('a second answer at once, and cutting more than was said, are refused', async () => {
    const server = await start({ answers: [{ say: 'One two', hold: 1 }] });
    const socket = await open(server);
    const [session] = server.sessions;
    socket.send(JSON.stringify({ type: 'response.create' }));
    socket.send(JSON.stringify({ type: 'response.create' }));
    await session?.until('response.create', 2);
    socket.send(JSON.stringify({ type: 'response.cancel' }));
    await session?.until('response.cancel');
    const id = session?.items[0]?.id;
    const cut = { type: 'conversation.item.truncate', item_id: id, content_index: 0 };
    socket.send(JSON.stringify({ ...cut, audio_end_ms: 101 }));
    await session?.until('conversation.item.truncate');

    expect(server.refused()).toStrictEqual([
      expect.stringContaining('active response in progress'),
      'Audio content of 100ms is already shorter than 101ms',
    ]);
  });

  test('silence after speech ends a turn, and only then is it written down', async () => {
    const server = await start({ hears: ['Hi'] });
    const socket = await open(server);
    const seen: unknown[] = [];
    socket.addEventListener('message', ({ data }) => {
      seen.push(kindof(data));
    });
    for (const audio of [quiet, loud, quiet]) {
      socket.send(JSON.stringify({ type: 'input_audio_buffer.append', audio }));
    }

    await expect.poll(() => seen.at(-1)).toMatch(/completed$/u);

    expect(seen).toStrictEqual([
      'session.created',
      'input_audio_buffer.speech_started',
      'input_audio_buffer.speech_stopped',
      'input_audio_buffer.committed',
      'conversation.item.added',
      'conversation.item.done',
      'conversation.item.input_audio_transcription.delta',
      'conversation.item.input_audio_transcription.completed',
    ]);
  });

  test.each(['', 'model=a&intent=transcription'])('no session opens with "%s"', async (query) => {
    await expect(open(await start(), query)).rejects.toThrow('closed');
  });

  test('requests over HTTP need a key and a file', async () => {
    const server = await start({ hears: ['Hi'] });
    const url = `${server.url}/v1/audio/transcriptions`;
    const body = new FormData();
    body.set('model', 'gpt-transcribe');
    const lost = await fetch(url, { method: 'POST', body, headers: key });
    body.set('file', new File(['raw'], 'audio.wav'));
    const wrongkind = await fetch(url, { method: 'POST', body, headers: key });
    const nobody = await fetch(url, { method: 'POST', body });

    expect([lost.status, wrongkind.status, nobody.status]).toStrictEqual([400, 400, 401]);
    expect(server.refused()).toStrictEqual([
      "Missing required parameter: 'file'.",
      'Invalid file format.',
      "You didn't provide an API key.",
    ]);
  });
});
