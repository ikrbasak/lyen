# `tsrs` is the only compiler

All packages are checked with `tsrs`, and the name `typescript` is an alias of it, so tools that import `typescript` get the same compiler. Inference is the main promise of Lyen and makes the types heavy, and a fast check keeps large type tests in every commit. The risk is that users have the official compiler: `pnpm check:pack` therefore installs the packed packages outside the workspace and compiles a program against them with the official `typescript`.

## Consequences

- Both names must have the same exact version, and are upgraded together.
- A dependency that only works with the official compiler cannot be used. That rules out `oxlint-tsgolint`.
