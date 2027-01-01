import type { LiveEvent } from '#src/live';
import type { Known } from '#src/realtime/known';
import { word } from '#src/realtime/wire';
import type { Json } from '#src/realtime/wire';

const transcription = 'conversation.item.input_audio_transcription';

type Turn = { readonly id: string; text?: string };

/**
 * Notes what the person says. Each turn is written down in its own time, but told in order.
 *
 * @param items - The conversation that the server has.
 * @param on - Who gets it.
 * @returns A function that takes what the server sent.
 */
export function hearing(items: Known, on: (event: LiveEvent) => void): (event: Json) => void {
  const turns: Turn[] = [];

  function write(id: string, text: string): void {
    const turn = turns.find((one) => one.id === id);
    if (turn) {
      turn.text = text.trim();
    }
    for (let [first] = turns; first?.text !== undefined; [first] = turns) {
      turns.shift();
      items.name(first.id, `user:${first.text}`);
      on({ type: 'said', text: first.text });
    }
  }
  const handlers: Readonly<Record<string, (event: Json) => void>> = {
    'input_audio_buffer.speech_started': () => {
      on({ type: 'speech' });
    },
    'input_audio_buffer.committed': (event) => {
      turns.push({ id: word(event, 'item_id') });
      items.add(word(event, 'item_id'), event.previous_item_id);
    },
    [`${transcription}.completed`]: (event) => {
      write(word(event, 'item_id'), word(event, 'transcript'));
    },
    [`${transcription}.failed`]: (event) => {
      write(word(event, 'item_id'), '');
    },
  };
  return (event) => {
    handlers[word(event, 'type')]?.(event);
  };
}
