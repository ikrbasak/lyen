---
name: lyen-style
description: House rules for the Lyen codebase. Use when writing, changing or reviewing any TypeScript, public API, test or documentation in the Lyen repo, or when adding a package to it.
---

# Lyen style

Lyen is a TypeScript-first AI orchestration framework. Its main promise is that tools declare what they need and get it fully typed. If another skill disagrees with this one, this one wins.

## API design

- **Inference first.** Callers should never write a type the compiler can work out. If an example needs a cast or a type argument besides `createKit<Deps>()`, redesign the API.
- **Declare, don't wrap.** A building block lists its dependencies in `needs` and receives only those in `deps`. Never ask users to write a factory that closes over a client.
- **Fail at compile time.** An undeclared, unknown or missing dependency must be a type error, not a runtime surprise.
- **Plain functions and objects.** No classes in the public API except errors. No decorators, no container, no global state.
- **Testable alone.** `run` works with fake deps, without `start`.
- **Small surface.** Export only what a user needs, only from `src/index.ts`. Adding an export later is easy; removing one breaks people.
- **`type`, never `interface`.** Extend with `&`.
- **No `any` in public types.** Use `unknown`, a constraint or a better generic.

The reference shape for a building block:

```ts
export type Tool<TDeps, TKey extends keyof TDeps, TSchema extends StandardSchemaV1, TData> = {
  readonly id: string;
  readonly input: TSchema;
  readonly needs: readonly TKey[];
  run(ctx: {
    input: StandardSchemaV1.InferOutput<TSchema>;
    deps: Pick<TDeps, TKey>;
  }): Promise<TData>;
};
```

Anything that contains building blocks needs the union of what they need. `start` must require exactly that union.

## Packages

- `@lyen/core` holds the kit, the types and the runtime. It has no runtime dependencies and never imports a database, vendor or model SDK.
- Each integration is its own package. Adapters depend on core; core never depends on an adapter.
- Accept any Standard Schema validator. Never require a specific one.
- Import Node's own modules as `node:*`, such as `node:path`, never `path`.
- ESM only, `sideEffects: false`, and nothing runs at import.
- Create a package only when there is real code for it.

## Names

- Keep variable names short, ideally one lowercase word: `db`, `cfg`, `opts`, `ctx`, `res`. Short must still be clear in context.
- Avoid camelCase. First look for a single word, then group into an object: `retry.max`, not `maxRetries`.
- Use camelCase only when there is no reasonable alternative, such as a name set by a library, a tool's config or a JavaScript built-in. `createKit` is an accepted exception.
- Never use SCREAMING_CASE, including for constants. Environment variables are the only exception: read them in one place and map them to short names.
- Types use PascalCase. File names are lowercase, with hyphens if needed.

## Generics

- Every type parameter is `T` plus a word that says what it is: `TConfig`, `TOptions`, `TData`, `TDeps`.
- Never use a single letter such as `T`, `S`, `K` or `X`, even for one parameter. This includes `infer TItem` and `[TKey in keyof TDeps]`.
- Only type parameters get the prefix. Ordinary types do not: `Deps`, not `TDeps`.

```ts
// Yes
declare function load<TOptions, TData>(opts: TOptions, from: TData): Promise<TData>;

// No
declare function load<T, S>(opts: T, from: S): Promise<S>;
```

## Config and constants

Group related values in one object, by topic. Do not write one `const` per value, and do not build one global object for unrelated things.

```ts
// Yes
export const cfg = {
  retry: { max: 3, delay: 200 },
  http: { port: 3000 },
} as const;

// No
export const MAX_RETRIES = 3;
export const retryDelay = 200;
```

## Tests

- Write the type test before the implementation.
- For every public API, test what must compile and what must not. Type tests go in `*.test-d.ts` and use `expectTypeOf`. Expected failures use `@ts-expect-error`, one per case, with a short reason.
- Runtime tests go through the public API, with fake deps instead of module mocks.
- Pure config files and constants need no tests.
- The type checker is `tsrs`, not `tsc`, including in Vitest's `typecheck.checker`.

## Documentation

- Every public export has a TSDoc comment: what it is for, what can go wrong, and one short example.
- Longer examples live in `examples/` and are typechecked in CI, so they cannot go stale.
- Comments explain why, not what.
- Write impersonally, also in comments, error messages and changesets. Name the thing, such as "this package" or "the app", and avoid the first person plural and its possessives.
- Record a decision in `docs/adr/` when it is hard to reverse, would surprise a reader and had real alternatives.

## Before you finish

Read your diff once more and check:

1. No single-letter generics, no SCREAMING_CASE, no avoidable camelCase.
2. No `any`, casts or disabled lint rules added to make something pass.
3. No new export, dependency or package that the task did not need.
4. New public API has type tests for both success and failure, and TSDoc.
