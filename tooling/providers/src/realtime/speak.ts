import { setImmediate as breathe } from 'node:timers/promises';
import type { Json } from '#src/json';
import { add, cfg } from '#src/realtime/state';
import type { Item, Running, Spoken, State } from '#src/realtime/state';

type Turn = { readonly state: State; readonly run: Running; readonly answer: Spoken };

type Said = { readonly text: string | undefined; readonly phase: string; readonly at: number };

// Says the words one by one, until someone cancels.
async function words(
  { state, run, answer }: Turn,
  text: string,
  { item, about }: { readonly item: Item; readonly about: Json },
): Promise<void> {
  const pieces = text.split(/(?<= )/u);
  for (const [at, piece] of pieces.entries()) {
    if (at === answer.hold) {
      await run.stop.promise;
    }
    if (run.cancelled) {
      return;
    }
    item.text += piece;
    item.ms = (item.ms ?? 0) + cfg.piece;
    state.spoke = true;
    const delta = Buffer.alloc(cfg.piece * cfg.bytes, at + 1).toString('base64');
    state.send({ type: 'response.output_audio_transcript.delta', ...about, delta: piece });
    state.send({ type: 'response.output_audio.delta', ...about, delta });
    await breathe();
  }
}

async function message(turn: Turn, { text, phase, at }: Said): Promise<readonly Json[]> {
  const { state, run } = turn;
  const { send, id } = state;
  if (text === undefined || run.cancelled) {
    return [];
  }
  const item: Item = { id: id('item'), kind: 'assistant', text: '', ms: 0 };
  const own = { id: item.id, type: 'message', role: 'assistant', phase };
  const about = { response_id: run.id, item_id: item.id, output_index: at, content_index: 0 };
  send({
    type: 'response.output_item.added',
    response_id: run.id,
    output_index: at,
    item: { ...own, status: 'in_progress', content: [] },
  });
  add(state, item);
  await words(turn, text, { item, about });
  send({ type: 'response.output_audio.done', ...about });
  send({ type: 'response.output_audio_transcript.done', ...about, transcript: item.text });
  const status = run.cancelled ? 'incomplete' : 'completed';
  return [{ ...own, status, content: [{ type: 'output_audio', transcript: item.text }] }];
}

function call({ state, run, answer }: Turn): readonly Json[] {
  const { call: name, input = {} } = answer;
  if (name === undefined || run.cancelled) {
    return [];
  }
  const { send, id } = state;
  const item: Item = { id: id('item'), kind: 'function_call', text: id('call'), ms: undefined };
  add(state, item);
  const args = JSON.stringify(input);
  const about = { response_id: run.id, item_id: item.id, output_index: 1, call_id: item.text };
  send({ type: 'response.function_call_arguments.delta', ...about, delta: args });
  send({ type: 'response.function_call_arguments.done', ...about, name, arguments: args });
  const own = { type: 'function_call', name, call_id: item.text, arguments: args };
  return [{ id: item.id, status: 'completed', ...own }];
}

/**
 * Gives one answer.
 *
 * @param turn - The session, and what to say.
 */
export async function respond(turn: Turn): Promise<void> {
  const { state, run, answer } = turn;
  const base = { object: 'realtime.response', id: run.id, conversation_id: 'conv_1' };
  state.send({
    type: 'response.created',
    response: { ...base, status: 'in_progress', output: [], usage: null },
  });
  await breathe();
  const first = await message(turn, { text: answer.first, phase: 'commentary', at: 0 });
  const at = first.length;
  const last = await message(turn, { text: answer.say, phase: 'final_answer', at });
  const output = [...first, ...last, ...call(turn)];
  const ended = answer.fail === undefined ? 'completed' : 'failed';
  const status = run.cancelled ? 'cancelled' : ended;
  const error = { type: 'server_error', code: 'server_error', message: answer.fail };
  const { input, output: written, cached } = cfg.usage;
  state.running = undefined;
  state.send({
    type: 'response.done',
    response: {
      ...base,
      status,
      status_details: status === 'failed' ? { type: 'failed', error } : null,
      output,
      usage: {
        total_tokens: input + written,
        input_tokens: input,
        output_tokens: written,
        input_token_details: { cached_tokens: cached },
      },
    },
  });
}
