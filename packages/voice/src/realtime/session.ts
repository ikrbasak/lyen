import type { LiveEvent, LivePart, LiveSession } from '#src/live';
import { done, piece } from '#src/realtime/answer';
import { asked } from '#src/realtime/ask';
import { hearing } from '#src/realtime/hear';
import { createDesk } from '#src/realtime/job';
import { known } from '#src/realtime/known';
import { script } from '#src/realtime/lines';
import { samples } from '#src/realtime/samples';
import type { Line } from '#src/realtime/socket';
import { inside, trouble, word } from '#src/realtime/wire';
import type { Json } from '#src/realtime/wire';

export type Talk = {
  readonly session: LiveSession;
  /** Takes what the server sent. */
  readonly take: (event: Json) => void;
  /** Ends all that waits for the server. */
  readonly lose: (error: unknown) => void;
};

/**
 * Talks with a session that is ready.
 *
 * @param line - The connection.
 * @param on - Who gets what the person says.
 * @returns The session, and what it needs to be told.
 */
export function talk(line: Line, on: (event: LiveEvent) => void): Talk {
  const now = { count: 0 };
  const desk = createDesk();
  const items = known(line.send);
  const hear = hearing(items, on);

  // The ids of events tell later what an error is about, and which answer.
  const handlers: Readonly<Record<string, (event: Json) => void>> = {
    'conversation.item.added': (event) => {
      items.add(word(inside(event, 'item'), 'id'), event.previous_item_id);
    },
    'response.output_item.added': (event) => {
      desk.add(word(inside(event, 'item'), 'id'));
    },
    'response.done': (event) => {
      const { parts, keys, error } = done(event);
      // What belongs to half an answer is no part of the conversation.
      const lost = error ? desk.items() : [];
      for (const [id, key] of [...lost.map((one) => [one, 'lost'] as const), ...keys]) {
        items.name(id, key);
      }
      for (const part of parts) {
        desk.push(part);
      }
      desk.free(...(error ? [error] : []));
    },
    error: (event) => {
      const error = inside(event, 'error');
      const cause = word(error, 'event_id');
      const [about, which] = cause.split('_');
      if (about === 'ask' || about === 'cancel') {
        // There is no answer, or not any more. By now it can be the turn of the next one.
        if (Number(which) === now.count) {
          desk.free(trouble(error));
        }
      } else if (about !== 'delete') {
        // The model does not know all that it should, so its answer is of no use.
        items.refuse(cause);
        desk.fail(trouble(error));
      }
    },
  };

  const session: LiveSession = {
    send: samples((audio) => {
      line.send({ type: 'input_audio_buffer.append', audio });
    }),
    answer: (req): AsyncIterable<LivePart> => {
      if (req.format) {
        throw new Error('A realtime model cannot give structured answers');
      }
      return desk.work(
        req.signal,
        () => {
          const { instructions, lines } = script(req.messages);
          items.become(lines);
          now.count += 1;
          const response = asked(req, instructions);
          line.send({ type: 'response.create', event_id: `ask_${now.count}`, response });
        },
        () => {
          line.send({ type: 'response.cancel', event_id: `cancel_${now.count}` });
        },
      );
    },
    close: line.close,
  };
  return {
    session,
    take: (event): void => {
      const part = piece(event);
      if (part) {
        desk.push(part);
      }
      hear(event);
      handlers[word(event, 'type')]?.(event);
    },
    lose: desk.lose,
  };
}
