import type { More, NewRunOptions, QueueOptions, ResultOptions, RunOptions } from '#src/options';
import type { Stream } from '#src/run/stream';
import type { Unit } from '#src/tool/exec';
import { find } from '#src/tool/exec';
import type { Background } from '#src/worker/background';
import type { LooseOptions } from '#src/worker/again';
import type { Peeked } from '#src/worker/peek';
import type { LooseQueue } from '#src/worker/control';

/**
 * One tool, agent or workflow of an app, found by a name that is only known while the app runs.
 * Its methods are those of the {@link App}, but the types of what goes in and comes out are not
 * known. The input is checked all the same, and a wrong one rejects with a `ValidationError`.
 */
export type Named<TContext = Record<never, never>> = {
  readonly run: (input: unknown, ...more: More<TContext, NewRunOptions>) => Promise<unknown>;
  readonly stream: (input: unknown, ...more: More<TContext, NewRunOptions>) => Stream<unknown>;
  readonly queue: (input: unknown, ...more: More<TContext, QueueOptions>) => Promise<string>;
  readonly resume: (id: string, answer: unknown, ...more: More<TContext>) => Promise<unknown>;
  readonly continue: (id: string, ...more: More<TContext>) => Promise<unknown>;
  /** Rejects if there is no step `from`. */
  readonly restart: (
    id: string,
    opts: More<TContext, RunOptions & { readonly from: string }>[0] & { readonly from: string },
  ) => Promise<unknown>;
  readonly result: (id: string, opts?: ResultOptions) => Promise<unknown>;
  readonly follow: (id: string, opts?: ResultOptions) => Stream<unknown>;
  readonly peek: (id: string) => Promise<Peeked<unknown>>;
};

/** Finds what an app can run by a name from outside. */
export type Naming<TContext> = {
  /**
   * Finds a tool, agent or workflow by a name that comes from outside, such as from an address or
   * from `app.list`. If the name is known while you write the code, use `app.run` and the others,
   * which check the types. Throws a {@link NotFoundError} if there is none.
   *
   * It finds everything in the app, so decide first what the caller may run.
   *
   * @example
   * ```ts
   * const stream = app.named(params.name).stream(await request.json());
   * ```
   */
  named: (name: string) => Named<TContext>;
};

type Runs = {
  readonly run: (name: string, input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (name: string, input: unknown, opts?: LooseOptions) => Stream<unknown>;
} & Pick<Background, 'queue' | 'resume' | 'continue' | 'restart' | 'result' | 'follow' | 'peek'>;

/** A {@link Named}, once the types of the context no longer matter. */
type LooseNamed = {
  readonly run: (input: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly stream: (input: unknown, opts?: LooseOptions) => Stream<unknown>;
  readonly queue: (input: unknown, opts?: LooseQueue) => Promise<string>;
  readonly resume: (id: string, answer: unknown, opts?: LooseOptions) => Promise<unknown>;
  readonly continue: (id: string, opts?: LooseOptions) => Promise<unknown>;
  readonly restart: (
    id: string,
    opts: LooseOptions & { readonly from: string },
  ) => Promise<unknown>;
} & Pick<Named, 'result' | 'follow' | 'peek'>;

export type LooseNaming = { readonly named: (name: string) => LooseNamed };

export function naming(tools: Readonly<Record<string, Unit>>, runs: Runs): LooseNaming {
  const res: LooseNaming = {
    named: (name) => {
      find(tools, name);
      return {
        run: async (input, opts) => runs.run(name, input, opts),
        stream: (input, opts) => runs.stream(name, input, opts),
        queue: async (input, opts) => runs.queue(name, input, opts),
        resume: async (id, answer, opts) => runs.resume(name, id, answer, opts),
        continue: async (id, opts) => runs.continue(name, id, opts),
        restart: async (id, opts) => runs.restart(name, id, opts),
        result: async (id, opts) => runs.result(name, id, opts),
        follow: (id, opts) => runs.follow(name, id, opts),
        peek: async (id) => runs.peek(name, id),
      };
    },
  };
  return res;
}
