import type { Kit, Run, Schema, Tool } from '@lyen/core';
import { input } from '#src/input';
import type { Point } from '#src/input';
import type { Upload, View } from '#src/options';
import { asking, once } from '#src/setup';
import type { Setup } from '#src/setup';

type Naming<TDeps, TKey extends keyof TDeps> = Tool<
  TDeps,
  TKey,
  Schema<Point & { readonly name: string }>,
  View
>;

/** A value that a model can use, but never sees. */
export type Secret<TDeps> = {
  /** Tells the model what it is, such as "The password of the shop". */
  readonly description: string;
  /** The hosts that may get it, such as `shop.example`. Everyone else is refused. */
  readonly hosts: readonly string[];
  readonly value: (ctx: { readonly deps: TDeps; readonly run: Run }) => string | Promise<string>;
};

/** What {@link secretTool} takes. */
export type SecretToolOptions<TDeps, TKey extends keyof TDeps> = Setup<TDeps, TKey> & {
  /** The secrets by the name that the model uses. */
  readonly secrets: Readonly<Record<string, Secret<Pick<TDeps, NoInfer<TKey>>>>>;
};

const point = ['page', 'ref', 'element', 'name'] as const;

function list(all: Readonly<Record<string, { readonly description: string }>>): string {
  return Object.entries(all)
    .map(([name, { description }]) => `${name} (${description})`)
    .join(', ');
}

function pick<TItem>(all: Readonly<Record<string, TItem>>, name: string): TItem {
  const item = Object.hasOwn(all, name) ? all[name] : undefined;
  if (item === undefined) {
    throw new Error(`There is no "${name}"`);
  }
  return item;
}

/**
 * Makes a tool that fills a password field with a secret. The model names the
 * secret and never sees it: not in the page, in an error or in a picture. It
 * only goes over HTTPS, and only to the hosts that you list for it.
 *
 * @param kit - The kit of your app, or its `tool` function in an object.
 * @param opts - The secrets, whose session to use, and what a person must approve.
 * @returns The tool.
 *
 * @example
 * ```ts
 * const secret = secretTool(kit, {
 *   ...setup,
 *   secrets: {
 *     shop: {
 *       description: "The password of the shop",
 *       hosts: ["shop.example"],
 *       value: ({ deps }) => deps.vault.read("shop"),
 *     },
 *   },
 * });
 * ```
 */
export function secretTool<TDeps, TKey extends keyof TDeps>(
  kit: Pick<Kit<TDeps>, 'tool'>,
  opts: SecretToolOptions<TDeps, TKey>,
): Naming<TDeps, TKey> {
  const { id, name: title, needs, open, secrets } = opts;
  return kit.tool({
    id: `${id}-secret`,
    name: `${title}: secret`,
    description: `Fills a password field with a secret that you cannot see. There is: ${list(secrets)}`,
    input: input({ needs: point, names: Object.keys(secrets) }),
    needs,
    approve: asking(opts, 'secret'),
    run: async ({ input: { page, name, ...target }, signal, ...ctx }) => {
      const { hosts, value: read } = pick(secrets, name);
      const value = await read(ctx);
      if (value === '') {
        throw new Error(`The secret "${name}" is empty`);
      }
      await once(ctx);
      return open(ctx).act(page, { type: 'secret', value, hosts, ...target }, { signal });
    },
  });
}

/** What {@link uploadTool} takes. */
export type UploadToolOptions<TDeps, TKey extends keyof TDeps> = Setup<TDeps, TKey> & {
  /** The files by the name that the model uses. */
  readonly files: Readonly<
    Record<
      string,
      {
        /** Tells the model what it is, such as "The signed contract". */
        readonly description: string;
        readonly read: (ctx: {
          readonly deps: Pick<TDeps, NoInfer<TKey>>;
          readonly run: Run;
        }) => Upload | Promise<Upload>;
      }
    >
  >;
};

/**
 * Makes a tool that puts a file into a field of a page. The model chooses only
 * from the files that you list, and each goes only to its own hosts. Without
 * this tool, an agent can upload nothing.
 *
 * @param kit - The kit of your app, or its `tool` function in an object.
 * @param opts - The files, whose session to use, and what a person must approve.
 * @returns The tool.
 *
 * @example
 * ```ts
 * const upload = uploadTool(kit, {
 *   ...setup,
 *   files: {
 *     contract: {
 *       description: "The signed contract",
 *       read: async ({ deps }) => ({
 *         name: "contract.pdf",
 *         media: "application/pdf",
 *         data: await deps.files.read("contract.pdf"),
 *         hosts: ["shop.example"],
 *       }),
 *     },
 *   },
 * });
 * ```
 */
export function uploadTool<TDeps, TKey extends keyof TDeps>(
  kit: Pick<Kit<TDeps>, 'tool'>,
  opts: UploadToolOptions<TDeps, TKey>,
): Naming<TDeps, TKey> {
  const { id, name: title, needs, open, files } = opts;
  return kit.tool({
    id: `${id}-upload`,
    name: `${title}: upload`,
    description: `Puts a file into a field for files. There is: ${list(files)}`,
    input: input({ needs: point, names: Object.keys(files) }),
    needs,
    approve: asking(opts, 'upload'),
    run: async ({ input: { page, name, ...target }, signal, ...ctx }) => {
      const file = await pick(files, name).read(ctx);
      await once(ctx);
      return open(ctx).act(page, { type: 'upload', file, ...target }, { signal });
    },
  });
}
