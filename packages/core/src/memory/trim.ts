import type { Block, Message } from '#src/agent/message';

/** Messages with only a part of what the agent wrote, and what belongs to none of them. */
export type Trimmed = { readonly messages: readonly Message[]; readonly rest: string };

// How much of a text a person got, and how far that is in all they got. They may also have got
// texts that are in no message, such as an answer that a goal refused.
function part(
  got: string,
  from: number,
  text: string,
): { readonly size: number; readonly end: number } {
  const at = got.indexOf(text, from);
  if (at !== -1) {
    return { size: text.length, end: at + text.length };
  }
  for (let begin = from; begin < got.length; begin += 1) {
    if (text.startsWith(got.slice(begin))) {
      return { size: got.length - begin, end: got.length };
    }
  }
  return { size: 0, end: from };
}

// With what only the provider can read, the model would still know the whole text.
function shorten(blocks: readonly Block[], texts: ReadonlyMap<Block, string>): readonly Block[] {
  const calls = blocks.some(({ type }) => type === 'call');
  return blocks.flatMap((block): readonly Block[] => {
    if (block.type !== 'text') {
      return block.type === 'reasoning' && !calls ? [] : [block];
    }
    const text = texts.get(block) ?? '';
    return text === '' ? [] : [{ type: 'text', text }];
  });
}

/**
 * Takes out of messages what a person did not get. Calls and results stay, because they happened.
 *
 * @param messages - The messages of a run.
 * @param got - All that the person got of the texts in them.
 * @returns The messages, without those that are empty now.
 */
export function trim(messages: readonly Message[], got: string): Trimmed {
  let from = 0;
  const kept = messages.flatMap((message): readonly Message[] => {
    if (message.role !== 'assistant') {
      return [message];
    }
    const texts = new Map<Block, string>();
    let whole = true;
    for (const block of message.content) {
      if (block.type === 'text') {
        const { size, end } = part(got, from, block.text);
        from = end;
        whole &&= size === block.text.length;
        texts.set(block, block.text.slice(0, size));
      }
    }
    const content = whole ? message.content : shorten(message.content, texts);
    return content.length > 0 ? [{ role: 'assistant', content }] : [];
  });
  return { messages: kept, rest: got.slice(from) };
}
