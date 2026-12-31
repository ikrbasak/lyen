import type { FileBlock } from '#src/agent/message';

// Data from outside can never have a symbol, so it cannot pass for this.
const mark = Symbol.for('lyen.attached');

/** What a model sees of a result that has files. */
export type Attached = {
  /** The text or data next to them. */
  readonly data: unknown;
  readonly files: readonly FileBlock[];
};

/**
 * Lets a model see pictures and other files in the result of a tool. Return it
 * from `show`, which decides what a model gets of a result.
 *
 * Guards on results check `data`, but not the files. The files are saved with
 * the messages, so keep them small. Which files a model can see depends on the
 * model and its provider.
 *
 * @param data - The text or data next to the files, for example what they show.
 * @param files - The files, as base64 text or with an address that the provider can open.
 * @returns What `show` returns.
 *
 * @example
 * ```ts
 * const photo = tool({
 *   ...rest,
 *   run: async ({ deps }) => deps.camera.take(),
 *   show: ({ place, png }) =>
 *     attach(`A photo of ${place}`, [{ type: "file", media: "image/png", data: png }]),
 * });
 * ```
 */
export function attach(data: unknown, files: readonly FileBlock[]): Attached {
  const res = { data, files, [mark]: true };
  return res;
}

/**
 * Finds out whether what `show` returned came from {@link attach}. Only code
 * that calls `show` itself needs this.
 *
 * @param value - What `show` returned.
 * @returns Whether it has files next to its data.
 *
 * @example
 * ```ts
 * const seen = photo.show?.(data);
 * const text = isattached(seen) ? seen.data : seen;
 * ```
 */
export function isattached(value: unknown): value is Attached {
  return typeof value === 'object' && value !== null && mark in value;
}
