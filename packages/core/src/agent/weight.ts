import type { Message } from '#src/agent/message';

// Roughly right for English, and only used to decide when to save space.
const letters = { token: 4 } as const;
const known = new WeakMap<Message, number>();

// A file costs a model far less than its length.
function brief(message: Message): unknown {
  const { content } = message;
  return typeof content === 'string'
    ? message
    : {
        ...message,
        content: content.map((block) => (block.type === 'file' ? block.media : block)),
      };
}

/**
 * Estimates the tokens of a message. The same message always has the same weight.
 *
 * @param message - The message.
 * @returns About how many tokens a model reads for it.
 */
export function weight(message: Message): number {
  const old = known.get(message);
  if (old !== undefined) {
    return old;
  }
  const size = JSON.stringify(brief(message)).length / letters.token;
  known.set(message, size);
  return size;
}

export function total(messages: readonly Message[]): number {
  return messages.reduce((sum, message) => sum + weight(message), 0);
}
