# `tsrs` is the only compiler

All packages are checked with `tsrs`, and the name `typescript` is an alias of it, so tools that import `typescript` get the same compiler. Inference is the main promise of Lyen and makes the types heavy, and a fast check keeps large type tests in every commit. The risk is that users have the official compiler, and no check compiles a program against the packages with it. A script did until 0.3.0. It was removed to keep the checks small.

## Consequences

- Both names must have the same exact version, and are upgraded together.
- A dependency that only works with the official compiler cannot be used. That rules out `oxlint-tsgolint`.
