import { setImmediate as breathe } from 'node:timers/promises';
import { need } from '#src/json';
import { add, cfg } from '#src/realtime/state';
import type { Item, State } from '#src/realtime/state';

// Writes down what a person said, after the turn is over, as the real one does.
async function write({ hears, send }: State, { id }: Item): Promise<void> {
  await breathe();
  const text = hears.shift();
  const about = { item_id: id, content_index: 0 };
  const type = 'conversation.item.input_audio_transcription';
  if (text === undefined) {
    const code = 'audio_unintelligible';
    const message = 'The audio could not be transcribed.';
    send({
      type: `${type}.failed`,
      ...about,
      error: { type: 'transcription_error', code, message, param: null },
    });
    return;
  }
  send({ type: `${type}.delta`, ...about, delta: text });
  const usage = { type: 'duration', seconds: 1 };
  send({ type: `${type}.completed`, ...about, transcript: text, usage });
}

/**
 * Makes an item of the sound in the buffer.
 *
 * @param state - The session.
 * @param id - The id of the item.
 */
export function commit(state: State, id: string = state.id('item')): void {
  const { bytes, items, send } = state;
  need(bytes > 0, 'Error committing input audio buffer: buffer too small.', {
    code: 'input_audio_buffer_commit_empty',
  });
  const item: Item = { id, kind: 'user', text: '', ms: bytes / cfg.bytes };
  state.bytes = 0;
  const before = items.at(-1)?.id ?? null;
  send({ type: 'input_audio_buffer.committed', previous_item_id: before, item_id: id });
  add(state, item);
  void write(state, item);
}

/**
 * Takes sound. Anything but silence is speech.
 *
 * @param state - The session.
 * @param data - The samples.
 */
export function append(state: State, data: Buffer): void {
  const { send, speech: id } = state;
  state.bytes += data.length;
  if (state.manual) {
    return;
  }
  const loud = data.some((byte) => byte !== 0);
  if (loud && id === undefined) {
    state.speech = state.id('item');
    const type = 'input_audio_buffer.speech_started';
    send({ type, audio_start_ms: 0, item_id: state.speech });
  } else if (!loud && id !== undefined) {
    state.speech = undefined;
    send({ type: 'input_audio_buffer.speech_stopped', audio_end_ms: 0, item_id: id });
    commit(state, id);
  }
}
