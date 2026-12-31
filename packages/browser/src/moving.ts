import { attach } from '@lyen/core';
import type { Kit, Schema, Tool } from '@lyen/core';
import { input } from '#src/input';
import type { Way } from '#src/input';
import type { Picture, TabInfo, View } from '#src/options';
import type { Setup } from '#src/setup';

/** The tools that only look at pages and move in them. */
export type MovingTools<TDeps, TKey extends keyof TDeps> = {
  readonly scroll: Tool<TDeps, TKey, Schema<{ readonly page: string; readonly to: Way }>, View>;
  readonly back: Tool<TDeps, TKey, Schema<{ readonly page: string }>, View>;
  /** Waits for a text, or for some seconds. */
  readonly wait: Tool<
    TDeps,
    TKey,
    Schema<{ readonly page: string; readonly text?: string; readonly seconds?: number }>,
    View
  >;
  /** Shows the model what is visible. */
  readonly picture: Tool<TDeps, TKey, Schema<{ readonly page: string }>, Picture>;
  readonly tabs: Tool<TDeps, TKey, Schema<Readonly<Record<never, never>>>, readonly TabInfo[]>;
  /** Closes a tab. */
  readonly leave: Tool<TDeps, TKey, Schema<{ readonly page: string }>, string>;
};

type Plan<TDeps, TKey extends keyof TDeps> = Pick<Setup<TDeps, TKey>, 'needs' | 'open'> & {
  readonly about: (key: string, text: string) => { id: string; name: string; description: string };
};

/**
 * Makes the tools that nobody has to approve.
 *
 * @param kit - The kit of the app.
 * @param plan - Whose session to use, and how to name the tools.
 * @returns The tools by name.
 */
export function moving<TDeps, TKey extends keyof TDeps>(
  kit: Pick<Kit<TDeps>, 'tool'>,
  plan: Plan<TDeps, TKey>,
): MovingTools<TDeps, TKey> {
  const { tool } = kit;
  const { needs, open, about } = plan;
  const res: MovingTools<TDeps, TKey> = {
    scroll: tool({
      ...about(
        'scroll',
        'Scrolls a page, for a picture, or if a page loads more at its end. The text of a page has all of it anyway.',
      ),
      input: input({ needs: ['page', 'to'] }),
      needs,
      run: async ({ input: { page, to }, signal, ...ctx }) =>
        open(ctx).act(page, { type: 'scroll', to }, { signal }),
    }),
    back: tool({
      ...about('back', 'Goes back to the page before this one, in the same tab.'),
      input: input({ needs: ['page'] }),
      needs,
      run: async ({ input: { page }, signal, ...ctx }) =>
        open(ctx).act(page, { type: 'back' }, { signal }),
    }),
    wait: tool({
      ...about('wait', 'Waits until a text is on the page, or for some seconds.'),
      input: input({ needs: ['page'], more: ['text', 'seconds'] }),
      needs,
      run: async ({ input: { page, ...more }, signal, ...ctx }) =>
        open(ctx).act(page, { type: 'wait', ...more }, { signal }),
    }),
    picture: tool({
      ...about(
        'picture',
        'Takes a picture of what is visible of a page. Use it only if the text of the page is not enough.',
      ),
      input: input({ needs: ['page'] }),
      needs,
      show: ({ page, url, data }) =>
        attach({ page, url }, [{ type: 'file', media: 'image/jpeg', data }]),
      run: async ({ input: { page }, signal, ...ctx }) => open(ctx).picture(page, { signal }),
    }),
    tabs: tool({
      ...about('tabs', 'Lists the open tabs.'),
      input: input({ needs: [] }),
      needs,
      run: async (ctx) => open(ctx).tabs(),
    }),
    leave: tool({
      ...about('leave', 'Closes the tab of a page.'),
      input: input({ needs: ['page'] }),
      needs,
      run: async ({ input: { page }, ...ctx }) => {
        await open(ctx).close(page);
        return 'Closed';
      },
    }),
  };
  return res;
}
