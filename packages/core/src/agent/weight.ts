import type { Message, ResultBlock } from '#src/agent/message';

// Roughly right for English, and only used to decide when to save space.
const cfg = { letters: 4, file: 1500 } as const;
const known = new WeakMap<Message, number>();

// Without the files of results, which cost a model far less than the length suggests.
function bare(block: ResultBlock): ResultBlock {
  const { files, ...rest } = block;
  return files ? rest : block;
}

function count(message: Message): number {
  if (message.role === 'tool') {
    return message.content.reduce((sum, { files = [] }) => sum + files.length, 0);
  }
  // Those of background calls come in a message.
  return message.role === 'user' && message.from === 'task' && typeof message.content !== 'string'
    ? message.content.filter(({ type }) => type === 'file').length
    : 0;
}

// The same for the files of people and models.
function brief(message: Message): unknown {
  if (message.role === 'tool') {
    return { ...message, content: message.content.map((block) => bare(block)) };
  }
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
  const size = JSON.stringify(brief(message)).length / cfg.letters + count(message) * cfg.file;
  known.set(message, size);
  return size;
}

export function total(messages: readonly Message[]): number {
  return messages.reduce((sum, message) => sum + weight(message), 0);
}
