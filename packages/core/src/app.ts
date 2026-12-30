import type { StandardSchemaV1 } from '@standard-schema/spec';
import { ValidationError } from '#src/error';
import type { Tool } from '#src/tool';

/** Tools by the key they are registered under. */
export type Tools<TDeps> = Readonly<
  Record<string, Tool<TDeps, keyof TDeps, StandardSchemaV1, unknown>>
>;

/** The union of the dependency keys that a set of tools needs. */
export type Needs<TTools extends Tools<never>> = TTools[keyof TTools]['needs'][number];

/**
 * A set of tools with their dependencies filled in. Returned by the `start`
 * function of a kit.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db } });
 * const data = await app.run("user", { id: "1" });
 * ```
 */
export interface App<TTools extends Tools<never>> {
  /**
   * Runs the tool registered under `name`. Validates `input` first, then passes
   * the tool only the dependencies it declared. Rejects with a
   * {@link ValidationError} if `input` is invalid, or with whatever the tool
   * throws.
   *
   * @example
   * ```ts
   * const data = await app.run("user", { id: "1" });
   * ```
   */
  run: <TName extends keyof TTools>(
    name: TName,
    input: StandardSchemaV1.InferInput<TTools[TName]['input']>,
  ) => ReturnType<TTools[TName]['run']>;
}

type Bag = Readonly<Record<string, unknown>>;

// Two signatures because the compiler cannot link a tool looked up by key to its
// own input, deps and result. Callers see the first, which the type tests cover.
export function launch<TDeps, TTools extends Tools<TDeps>>(opts: {
  tools: TTools;
  deps: Pick<TDeps, Needs<TTools>>;
}): App<TTools>;
export function launch({ tools, deps }: { tools: Tools<Bag>; deps: Bag }): {
  run: (name: string, input: unknown) => Promise<unknown>;
} {
  return {
    run: async (name, input): Promise<unknown> => {
      const tool = tools[name];
      if (!tool) {
        throw new Error(`Unknown tool: ${name}`);
      }
      const res = await tool.input['~standard'].validate(input);
      if (res.issues) {
        throw new ValidationError(tool.id, res.issues);
      }
      const own = Object.fromEntries(tool.needs.map((key) => [key, deps[key]]));
      return tool.run({ input: res.value, deps: own });
    },
  };
}
