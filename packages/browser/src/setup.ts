import type { Approve, Run } from '@lyen/core';
import { PageError } from '#src/error';
import type { Session, Target } from '#src/options';

/** What an agent wants to do, for a rule about approval. */
export type Wanted<TDeps> = {
  readonly action: 'visit' | 'click' | 'type' | 'choose' | 'press' | 'secret' | 'upload';
  /** What the model has passed to the tool. */
  readonly input: Readonly<Record<string, unknown>>;
  /** The address of the page now, or for `visit` the one to open. Nothing if the page is gone. */
  readonly url?: string;
  /**
   * Whether it is likely to send a form. True as well if that is not known. A page can also send
   * data in ways that nobody can see before.
   */
  readonly sends: boolean;
  readonly deps: TDeps;
  readonly run: Run;
  readonly signal: AbortSignal;
};

/** What all functions that make tools for a browser take. */
export type Setup<TDeps, TKey extends keyof TDeps> = {
  /** Begins the id of each tool, such as `web-click`. */
  readonly id: string;
  /** What people see, for example in an approval. */
  readonly name: string;
  readonly needs: readonly TKey[];
  /** Returns the session of the current customer. The model neither sees nor chooses it. */
  readonly open: (ctx: { readonly deps: Pick<TDeps, NoInfer<TKey>>; readonly run: Run }) => Session;
  /**
   * Which actions a person must approve: all that can change something, none, or those for which the
   * function returns true.
   */
  readonly approve:
    | boolean
    | ((wanted: Wanted<Pick<TDeps, NoInfer<TKey>>>) => boolean | Promise<boolean>);
};

type Input = Readonly<Record<string, unknown>> &
  Partial<Target> & { readonly page?: string | undefined; readonly url?: string | undefined };

/**
 * Turns the rule of the user into one for a tool.
 *
 * @param setup - The rule, and how to find the session.
 * @param action - What the tool does.
 * @returns The rule for the tool.
 */
export function asking<TDeps, TKey extends keyof TDeps>(
  setup: Setup<TDeps, TKey>,
  action: Wanted<TDeps>['action'],
): Approve<Input, Pick<TDeps, TKey>> {
  const { approve, open } = setup;
  if (typeof approve === 'boolean') {
    return approve;
  }
  return async (at) => {
    const { input } = at;
    if (action === 'visit') {
      const { url } = input;
      return approve({ ...at, action, sends: false, ...(url !== undefined && { url }) });
    }
    const known = await open(at).preview(input.page ?? '', {
      type: action,
      ...(input.ref !== undefined && { ref: input.ref }),
      ...(input.element !== undefined && { element: input.element }),
    });
    return approve({ ...at, ...known, action });
  };
}

type Once = {
  readonly step: <TData>(work: () => Promise<TData>) => Promise<TData>;
};

/**
 * Makes sure that an action is not done a second time after a crash or a retry.
 *
 * @param ctx - The run of the tool.
 */
export async function once(ctx: Once): Promise<void> {
  const mine = crypto.randomUUID();
  // Another try finds what the first one has saved.
  if ((await ctx.step(async () => mine)) !== mine) {
    throw new PageError(
      'unsure',
      'The run was cut off in the middle of this. It may have been carried out or not. Read the page before you try again',
    );
  }
}
