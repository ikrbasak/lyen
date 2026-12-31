import { setTimeout } from 'node:timers/promises';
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

// Gives a summary time to arrive while the agent works.
export const slow: Work = tool({
  ...load,
  run: async ({ input }) => {
    await setTimeout(2);
    return page(input);
  },
});
export function notes(count: number): string[] {
  return Array.from({ length: count }, (_item, at) => `Note ${at + 1}.`);
}

// The parts of a request that stand for older messages.
export function summaries(model: MockModel, at: number): string[] {
  return JSON.stringify(sent(model, at)).match(/Note \d\./gu) ?? [];
}

// What a run did in all: which results were sent, and which summary.
export function story(model: MockModel): string[] {
  return model.requests.map((req, at) => [...summaries(model, at), seen(req)].join(' ').trim());
}
