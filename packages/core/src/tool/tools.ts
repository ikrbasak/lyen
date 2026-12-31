import type { AnyTool } from '#src/tool/tool';

/** Tools by the key they are registered under. */
export type Tools<TDeps> = Readonly<Record<string, AnyTool<TDeps>>>;

/** The union of the dependency keys that a set of tools needs. */
export type Needs<TTools extends Tools<never>> = TTools[keyof TTools]['needs'][number];

/** What a tool returns. */
export type Data<TTool extends Tools<never>[string]> = Awaited<ReturnType<TTool['run']>>;

/** The dependencies of one tool that are given with each run. */
export type Own<TContext, TTool extends Tools<never>[string]> = Pick<
  TContext,
  keyof TContext & TTool['needs'][number]
>;
