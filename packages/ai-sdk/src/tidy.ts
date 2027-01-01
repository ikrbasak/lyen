import type { Block, CallBlock, Message, ResultBlock } from '@lyen/core';

const cfg = { longest: 64 } as const;

// Anthropic and OpenAI refuse the ids that some other providers make, such as `functions.look:0`.
// Everyone else gets them as they were, because a few read them back.
const strict = /anthropic|bedrock|^(?:openai|azure)\./iu;

type Names = {
  /** A name for a new call, and for the results that follow. */
  readonly make: (id: string) => string;
  readonly find: (id: string) => string;
};

function names(by: string): Names {
  const used = new Set<string>();
  const now = new Map<string, string>();
  const res: Names = {
    make: (id): string => {
      const clean = strict.test(by) ? id.replaceAll(/[^\w-]/gu, '_').slice(-cfg.longest) : id;
      let name = clean;
      // Some servers start to count again in each answer.
      for (let count = 2; used.has(name); count += 1) {
        const end = `_${count}`;
        name = `${clean.slice(-(cfg.longest - end.length))}${end}`;
      }
      used.add(name);
      now.set(id, name);
      return name;
    },
    find: (id) => now.get(id) ?? id,
  };
  return res;
}

// Broken JSON is kept as text, but Google only takes objects. The model still sees what it wrote.
function input(value: unknown): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value
    : { invalid: value };
}

function call(block: CallBlock, { make }: Names): CallBlock {
  const id = make(block.id);
  return block.by === undefined ? { ...block, id, input: input(block.input) } : { ...block, id };
}

function result<TBlock extends ResultBlock>(block: TBlock, { find }: Names): TBlock {
  return { ...block, id: find(block.id) };
}

const claude = /anthropic|bedrock/iu;

// Anthropic refuses text that is only an empty line, which others write before a call. For all
// others, a block with data stays, because its provider may need it back.
function isblank(block: Block, by: string): boolean {
  const empty = block.type === 'text' && block.text.trim() === '';
  return empty && (block.meta === undefined || claude.test(by));
}

function tidied(block: Block, all: Names): Block {
  if (block.type === 'call') {
    return call(block, all);
  }
  return block.type === 'result' ? result(block, all) : block;
}

/**
 * Makes a conversation that one provider wrote fit for another.
 *
 * @param messages - The conversation.
 * @param by - Who gets it.
 * @returns The same, with ids and inputs of calls that every provider takes.
 */
export function tidy(messages: readonly Message[], by: string): readonly Message[] {
  const all = names(by);
  return messages.map((message): Message => {
    if (message.role === 'assistant') {
      const content = message.content.filter((block) => !isblank(block, by));
      return { role: 'assistant', content: content.map((block) => tidied(block, all)) };
    }
    return message.role === 'tool'
      ? { role: 'tool', content: message.content.map((block) => result(block, all)) }
      : message;
  });
}
