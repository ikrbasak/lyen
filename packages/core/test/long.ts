import { z } from 'zod';
import { createKit } from '#src/index';
import type {
  Kit,
  Message,
  MockModel,
  ModelRequest,
  ResultBlock,
  Schema,
  Tool,
  Turn,
} from '#src/index';

export const kit: Kit<Record<never, never>> = createKit();
export const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: 'Help.' };

const words: Schema<string> = z.string();
const { tool } = kit;
type Work = Tool<Record<never, never>, never, Schema<string>, string>;

// About 1000 tokens that begin with the input.
export function page(input: string): string {
  return `${input}:`.padEnd(4000, 'x');
}

export const load: Work = tool({
  id: 'load',
  name: 'Load',
  description: 'Loads a page',
  input: words,
  needs: [],
  run: async ({ input }) => {
    if (input.startsWith('bad')) {
      throw new Error(page(input));
    }
    return page(input);
  },
});
export const later: Work = tool({ ...load, id: 'later', name: 'Later', background: true });

export function ask(...inputs: readonly string[]): Turn {
  return inputs.map((input) => ({ name: 'load', input }));
}

// As many steps as asked for, each with one page, and then an answer.
export function steps(count: number): Turn[] {
  return [...Array.from({ length: count }, (_item, at) => ask(`p${at}`)), 'Done'];
}

function short(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const [first = ''] = text.split(':');
  return text.startsWith('[Shortened') ? '-' : first;
}

export function results(messages: readonly Message[]): readonly ResultBlock[] {
  return messages.flatMap((message) => (message.role === 'tool' ? message.content : []));
}

// What a request has of each result: how it begins, or a dash for a note.
export function seen({ messages }: ModelRequest): string {
  return results(messages)
    .map(({ data }) => short(data))
    .join(' ');
}

export function sent(model: MockModel, at: number): readonly Message[] {
  return model.requests[at]?.messages ?? [];
}
