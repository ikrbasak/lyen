---
name: lyen-adapter
description: How to add a package to Lyen, or a backend for a store, cache, events, vectors or keywords, or to change one of those adapter types. Use when creating @lyen/anything, wrapping a database, vendor or protocol SDK, adding a method to an adapter type in core, or when packed tarballs or the shared contract cases fail.
---

# Packages and adapters

"Add a package" in `CLAUDE.md` has the steps. Copy `packages/sqlite` for a backend, and `packages/files` for a package that wraps a library.

## Design

- The type and the version in memory are in core. A backend only implements the type. If one backend needs a new method, ask whether all can offer it well.
- The user makes the client and passes it in. It fits typed dependencies, and settings, pools and credentials stay with the user. Describe only the few methods you call as a type, as `Pool` in `packages/postgres` does: no hard dependency on one driver, and easy to fake.
- What the user makes, the user closes. What the package opens, it closes.
- The SDK's types and errors stay inside. Translate errors into ones that core understands, and keep the original in `cause`.
- Name things after what they do for the user, not after the vendor.
- `@lyen/core` is a peer dependency, so an app has one copy of it.

Look up the current docs and version of an SDK before you design. Do not work from memory.

Before building on a dependency, check that it works with `tsrs`, is ESM or can be imported from it, and does not run code or write to the console at import. If its types need `skipLibCheck`, keep them out of the public types. If it does not work with `tsrs`, stop and report: never add the real `typescript`.

## Contract

`tooling/contract` has the cases that every backend passes:

```ts
test.each(store)('store: $name', async ({ run, expected }) => {
  await expect(run(create())).resolves.toStrictEqual(expected);
});
```

- A rule that all backends share belongs there, not in the tests of one. Add the case first, and see the version in memory pass it.
- A change of an adapter type touches core, `tooling/contract` and every backend in one commit.
- What differs between backends is tested in its package and written in its README.
- Usual mistakes: order of keys, `%` and `_` in a prefix, `undefined` as a value, quotes and Unicode, an empty list, writes at the same time, and one bad item in a batch that must leave the old ones in place.
- Servers start in Docker with a module of Testcontainers, in `test/setup.ts`, or are read from `POSTGRES_URL` and `REDIS_URL`. Do not install one.

Values go to a database as parameters. Text of a user never becomes query syntax.

## Before you finish

- [ ] The package is in `scripts/pack.ts`, in the list of names, in `deps`, and used once in the test program. This finds missing files and dependencies that the workspace hides.
- [ ] `dist` is the only thing published, and `exports` was written by tsdown.
- [ ] It has a README with a first example that works, its limits, and what it does when the backend is down.
- [ ] It has a changeset, and a line under "Layout" in `AGENTS.md`.
