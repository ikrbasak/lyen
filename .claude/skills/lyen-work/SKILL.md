---
name: lyen-work
description: How to build one target in the Lyen repo, from the worktree to a signed commit and the report. Use before starting any feature, fix or refactoring here, when briefing a subagent that will write code, and whenever a Lyen lint, type or test check fails and the fix is not obvious.
---

# Build one target

`CLAUDE.md` has the rules and the order of a target. This skill has what is easy to get wrong while doing it. Read `lyen-style` too, and `lyen-runtime` before touching how a run works.

## Start

1. In a worktree, compare `git rev-parse --show-toplevel` with the main checkout, and `git log -1` with `alpha`. Work on an old base costs a hard rebase later.
2. `mise trust`, `eval "$(mise env -s zsh)"`, `pnpm install --frozen-lockfile`, `pnpm turbo run build --concurrency=2`. Type-aware lint and the other packages read the built types of core, so build core again after changing its types.
3. `.local/` and `.claude/execution/` are ignored by Git, so a worktree does not have them. Read them in the main checkout, and put what belongs there in your report.
4. Read a similar feature with its tests before you design yours.

Never run a bare `git stash`: all worktrees share one stack. Make a temporary commit instead.

## Check

Inside a package, run the script of this skill. It fixes lint and format, then runs types, tests, type tests and lint, and fails if one of them fails:

```sh
zsh "$(git rev-parse --show-toplevel)/.claude/skills/lyen-work/scripts/check.sh"
```

Before the last commit, run every check from the table in `CLAUDE.md`. Several agents may share the machine, so pass `--concurrency=2` to turbo in a worktree. Run slow parts that do not depend on each other at the same time, but never leave one out.

Rerun a new test a few times if it depends on time or on several processes. A test that fails sometimes is a bug, not noise: `lyen-test` says how to find it.

## Lint

The rules are strict on purpose. Change the code, never the rule. What usually works:

| Complaint                             | Do this                                                                                 |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| Type of a returned object             | `const res: Thing = { ... }; return res;`, with return types on the functions inside it |
| Missing `@param` or `@returns`        | Use `//` for internal functions, and TSDoc for exported ones                            |
| Magic number                          | Name it in a `cfg` object, by topic                                                     |
| Too many lines, statements or imports | Split by idea into a new file, not by line count                                        |
| Function captures nothing             | Move it out, or write it inline where it is used                                        |
| Function passed straight to `map`     | `list.map((part) => change(part))`                                                      |
| `.then`, `new Promise`                | `await`, `Promise.withResolvers`                                                        |
| `null`                                | `undefined`                                                                             |
| Condition in a test                   | Two tests, or a helper outside of it                                                    |
| `toBe(true)`                          | Assert the value that matters                                                           |

A cast is not a fix. If a type does not follow, use a type guard, `satisfies`, a better generic or an overload, as `build` in `packages/core/src/agent/agent.ts` does.

## Test

`lyen-test` says where a test belongs. In short:

- See the test fail for the right reason first.
- Models are scripted: `mockModel` for most, `packages/core/test/hosted.ts` for raw parts of a stream. No live calls.
- `crashed` in `packages/core/test/crash.ts` gives what another process finds after a crash, and `paused` in `test/pause.ts` waits for a pause. Use both when a feature changes what a run saves.
- Cover errors, abort and timeout, not only what goes well.
- A feature that not everyone uses must not slow down those who do not. `pnpm check:speed` compares with the newest release. Add a case there if none covers it.

## Commit and report

Rebase with `git rebase -S alpha` if `alpha` has moved, then check again. Report:

- the branch, the commits and the public API with a short example,
- decisions and why,
- what you ran and what it said,
- known limits, and what you did not do. "Only tested with scripted models" is such a limit.
