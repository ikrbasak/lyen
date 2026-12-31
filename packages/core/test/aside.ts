import { z } from 'zod';
import { createKit } from '#src/index';
import type { Kit, Message, MockModel, Model, ModelPart, Schema, Tool } from '#src/index';

export type Deps = { hook: (input: string, signal: AbortSignal) => Promise<string> };

export const kit: Kit<Deps> = createKit<Deps>();
const { tool } = kit;
type Work = Tool<Deps, keyof Deps, Schema<string>, string>;

export const about = { id: 'chat', name: 'Chat', description: 'Answers', instructions: '' };
const words: Schema<string> = z.string();
export const common: {
  readonly description: string;
  readonly input: Schema<string>;
  readonly background: true;
} = { description: 'Works', input: words, background: true };

export const slow: Work = tool({
  ...common,
  id: 'slow',
  name: 'Slow',
  needs: ['hook'],
  run: async ({ input: text, deps, signal }) => deps.hook(text, signal),
});
export const quick: Work = tool({ ...slow, id: 'quick', name: 'Quick', background: false });
export const sure: Work = tool({
  ...common,
  id: 'sure',
  name: 'Sure',
  needs: [],
  run: async ({ input: text, ask }) => `${text}: ${await ask(text, z.string())}`,
});
export const now: Work = tool({ ...sure, id: 'now', name: 'Now', background: false });
type Names = 'slow' | 'quick' | 'sure' | 'now';
export const tools: Readonly<Record<Names, Work>> = {
  slow,
  quick,
  sure,
  now,
};

export function call(name: Names, input: string): { name: string; input: string } {
  return { name, input };
}

export function last(model: MockModel, at: number): Message | undefined {
  return model.requests[at]?.messages.at(-1);
}

// What the model was told about finished calls in one step.
export function news(model: MockModel, at: number): unknown {
  const content = last(model, at)?.content;
  const text = typeof content === 'string' ? content : '[]';
  return JSON.parse(text.slice(text.indexOf('[{')));
}

export async function echo(input: string): Promise<string> {
  return input;
}

export async function forever(_input: string, signal: AbortSignal): Promise<string> {
  const { promise, reject } = Promise.withResolvers<string>();
  signal.addEventListener('abort', () => {
    reject(signal.reason);
  });
  return promise;
}

// Answers from the second step on only once the gate is open.
export function gated(model: Model, gate: Promise<unknown>): Model {
  const seen = { count: 0 };
  return {
    id: 'gated',
    async *stream(req): AsyncGenerator<ModelPart> {
      seen.count += 1;
      await (seen.count > 1 ? gate : undefined);
      yield* model.stream(req);
    },
  };
}

// Does some steps, and then waits for the hook.
export function stepper(id: string, once: (key: string) => Promise<string>): Work {
  return tool({
    ...common,
    id,
    name: id,
    needs: ['hook'],
    run: async ({ input: text, step, deps, signal }) => {
      for (const part of ['1', '2', '3']) {
        await step(async () => once(text + part));
      }
      return text + (await deps.hook(text, signal));
    },
  });
}
