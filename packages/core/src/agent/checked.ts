import { teller } from '#src/agent/hosted';
import type { Job, State } from '#src/agent/job';
import type { Block } from '#src/agent/message';
import type { Model, ModelRequest } from '#src/agent/model';
import { append } from '#src/agent/reply';
import { ask } from '#src/agent/step';
import type { Again, Filter, Step } from '#src/agent/step';
import { RetryError } from '#src/guard/check';
import type { Sieve } from '#src/guard/live';
import { GuardError } from '#src/run/error';
import type { Scope } from '#src/run/scope';

// Replaces the texts by what the guards made of them, by the place of the block.
function replace(blocks: readonly Block[], texts: ReadonlyMap<number, string>): readonly Block[] {
  return blocks.map((block, at) => {
    const text = texts.get(at) ?? '';
    return block.type !== 'text' || block.text === text ? block : { ...block, text };
  });
}

// Checks the texts of an answer while they are written, and tells what passed.
function filter({ guards, hosted }: Job, scope: Scope): Filter {
  const { tell, close } = teller(scope, hosted);
  const texts = new Map<number, string>();
  const state: { at: number; sieve?: Sieve; failed?: { readonly error: unknown } } = { at: -1 };

  async function take(work: Promise<string> | undefined): Promise<void> {
    try {
      const text = (await work) ?? '';
      texts.set(state.at, (texts.get(state.at) ?? '') + text);
      tell({ type: 'text', text });
    } catch (error) {
      state.failed ??= { error };
    }
  }

  const res: Filter = {
    push: async (text, at) => {
      if (at !== state.at) {
        await (state.failed ? undefined : take(state.sieve?.end('')));
        Object.assign(state, { at, sieve: guards.sieve() });
      }
      if (!state.failed) {
        await take(state.sieve?.push(text));
      }
      // The model may finish an answer that it will write again, because only the end says what it cost.
      return !state.failed || state.failed.error instanceof RetryError;
    },
    end: async (blocks) => {
      if (!state.failed) {
        await take(state.sieve?.end(''));
      }
      if (state.failed) {
        throw state.failed.error;
      }
      const content = await guards.rest(replace(blocks, texts));
      for (const block of content) {
        if (block.type !== 'reasoning' && block.type !== 'text') {
          tell(block);
        }
      }
      close(content);
      return content;
    },
  };
  return res;
}

/** An answer, and what returns it once it was checked, if there are guards for it. */
export type Written = {
  readonly step: Step;
  readonly check?: () => Promise<readonly Block[]>;
};

/**
 * Asks the model. Guards see a text before anyone else does, so with guards it
 * is told after the check, or in pieces if all of them can work like that.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param models - The models to try, in order.
 * @param req - The request.
 * @param again - Asked for another request when this one is too long for a model.
 * @returns The answer, and its check.
 */
export async function write(
  job: Job,
  models: readonly Model[],
  req: ModelRequest,
  again?: Again,
): Promise<Written> {
  const { guards, scope, hosted } = job;
  // What a tool of the provider found can be in the text, so the text waits for its check.
  const found = hosted.length > 0 && guards.has('result');
  if (!found && !guards.has('output')) {
    return { step: await ask(models, req, scope, { again }) };
  }
  if (!found && guards.live && scope.emit) {
    const step = await ask(models, req, scope, { again, make: (own) => filter(job, own) });
    return { step, check: async () => step.filter?.end(step.blocks) ?? step.blocks };
  }
  const step = await ask(models, req, { ...scope, emit: undefined }, { again });
  return {
    step,
    check: async (): Promise<readonly Block[]> => {
      const content = await guards.output(step.blocks);
      const { tell, close } = teller(scope, hosted);
      for (const block of content.filter(({ type }) => type !== 'reasoning')) {
        tell(block);
      }
      close(content);
      return content;
    },
  };
}

/**
 * Adds an answer to the messages once it was checked. If a guard asks for
 * another one, the answer is left out, and the model reads the reason.
 *
 * @param job - The agent's settings and the run it is part of.
 * @param state - How far the agent is, with what the answer has used.
 * @param check - Returns the checked answer.
 * @returns The state to go on from.
 */
export async function checked(
  job: Job,
  state: State,
  check: () => Promise<readonly Block[]>,
): Promise<State> {
  try {
    return append(state, [{ role: 'assistant', content: await check() }]);
  } catch (error) {
    if (!(error instanceof RetryError)) {
      throw error;
    }
    const { guard, reason, max } = error;
    const count = state.refused?.[guard] ?? 0;
    if (count >= max) {
      throw new GuardError(guard, 'output', reason);
    }
    job.scope.log.info({ agent: job.id, run: job.scope.id, guard }, 'Asking for another answer');
    const content = `Your last answer was refused and nobody has seen it. The reason: ${reason}\nAnswer again.`;
    const next = append(state, [{ role: 'user', content, from: 'guard' }]);
    return { ...next, refused: { ...state.refused, [guard]: count + 1 } };
  }
}
