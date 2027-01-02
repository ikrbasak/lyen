---
name: lyen-test
description: How to test Lyen and how to find out why a test fails, above all one that fails only sometimes. Use when a bug is found or fixed, when writing tests for agents, runs, workers, conversations or backends, when choosing between a unit test, the shared contract cases and a scenario, when a test is flaky or times out, when the pre-push check fails but CI is green or the other way round, and when a bug depends on two processes, a crash or the order of events.
---

# Test

`lyen-style` has the rules for a test file, and `lyen-work` the scripts to run. This skill says where a test belongs, and how to get to the cause of a failure.

## Where a test belongs

| What it proves                                  | Where                                                 |
| ----------------------------------------------- | ----------------------------------------------------- |
| Behavior of one package, through its public API | `packages/*/test`, with `mockModel` and fake `deps`   |
| What must and must not compile                  | `*.test-d.ts`, for success and failure                |
| What every backend must do                      | A case in `tooling/contract`, which each of them runs |
| That a provider accepts what is sent            | `tooling/providers`, a local server that refuses      |
| A whole app that is killed and started again    | `tooling/scenarios`, also for each example            |
| That the packed packages work for a user        | `pnpm check:pack`, outside of Turborepo and its cache |
| That nothing got much slower                    | a case in `scripts/cases.ts`, for `pnpm check:speed`  |
| How the site looks and moves                    | Playwright by hand, as `lyen-design` describes        |

Helpers for conversations are in `packages/core/test/talk`: `boot` makes one more process on the same store, `begin` a worker that ends with the test, `held` a model that waits, and `open` and `shows` what a page would show.

## A test for a bug

`AGENTS.md` has the rule: report, get a yes, test, fix. What makes the test worth keeping:

1. Write it before the fix, through the public API, the way a user would meet the bug.
2. Run it and read the failure. It must fail because of the bug, and not because of a typo or a missing import.
3. Ask where else the same mistake can show: the other ways to start the same thing (`run`, `stream`, a worker, a resume), the empty and the largest input, and the case that worked before and must go on working. Test those that go through other code.
4. Fix it, and see the tests pass. If one was written after the fix, take the fix out for a moment and see it fail.
5. Name the test after what must hold, not after the bug.

If every backend could have the bug, the test is a case in `tooling/contract`.

## A test that fails sometimes

Treat it as a bug in Lyen until shown otherwise. `app.listen` lost messages in 0.1.0, and the only sign was one failed run on a busy machine.

1. Read what was expected and what came. A wrong **value** is a race. A **timeout** of a Docker test is often only load.
2. Run that one test several times alone. If it passes, that says only that it is rare.
3. Read the code for a place where one process has done half of something that another one can already see: two writes that belong together, or a look between a write and its announcement.
4. Prove it by making that moment longer, not by repeating the test until it fails. Wrap the store, wait after the first write, and let the other process look. `gap` in `packages/core/test/talk/gap.test.ts` does that.
5. Keep that as the test. See it fail without the fix and pass with it.

Wait for what happens and never for a time: a promise that the fake resolves, or `vi.waitFor`. `vi.waitFor` gives up after one second, which is too short where servers and processes are involved: `until` in the tests of `packages/a2a` and `packages/mcp` waits as long as the test may. To show that something does **not** happen, wait until the code had its chance, such as two more looks at the store. An empty list right after the start proves nothing.

A short limit in a test often covers more than what the test is about, such as the first page of a browser. Give everything else its usual time, and shorten only the part that must run out. `packages/browser/test/act.test.ts` does that with `AbortSignal.timeout`, and `packages/core/test/agent/resume.test.ts` moves a fake `Date` over a long sleep.

## When only this machine fails

The pre-push check runs four tasks at once, as `turbo.json` says for all commands, and several start containers. With more, suites that are fine run out of time. On a small machine they can run into their time limit:

1. Look at the log for `FAIL`, and decide with the list above whether it is load.
2. Run the suite alone through Turborepo: `pnpm turbo run test --filter=@lyen/sandbox`. Passed results are cached, so the next push does not repeat them.
3. Push again. Never skip the hook, and never raise a time limit to hide the load.

A push that the hook has refused is not on GitHub. So CI there is about an older commit: compare the id before you trust a green check.
