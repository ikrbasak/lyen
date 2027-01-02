# Lyen

A TypeScript-first AI orchestration framework. Tools declare the clients they need, and the runtime passes them in, fully typed. `CLAUDE.md` is a symlink to this file.

## Commands

| Task                        | Command                                                            |
| --------------------------- | ------------------------------------------------------------------ |
| Install tools and Git hooks | `mise install --locked`                                            |
| Install packages            | `pnpm install --frozen-lockfile`                                   |
| Run every check             | `pnpm turbo run build typecheck test test:types lint format:check` |
| Format all files            | `pnpm format`                                                      |
| Check one package           | `pnpm turbo run test --filter=@lyen/core`                          |
| Run one example             | `pnpm turbo run start --filter=@lyen/example-basic`                |
| Write documentation         | `pnpm --filter @lyen/site dev`                                     |
| Check the packed tarball    | `pnpm check:pack`                                                  |
| Compare the speed with npm  | `pnpm check:speed`                                                 |
| Describe a release change   | `pnpm changeset`                                                   |

## Layout

- `packages/*`: published packages. `packages/core` is `@lyen/core`, `packages/ai-sdk` adapts AI SDK providers, `packages/sqlite` keeps data in SQLite, `packages/postgres` in Postgres, `packages/redis` in Redis, `packages/evals` measures quality, `packages/rag` searches documents and keeps knowledge, `packages/files` reads HTML, PDF, Word, PowerPoint and Excel files, `packages/sandbox` runs programs and keeps files for agents, `packages/browser` uses web pages, `packages/chat` talks to people on chat platforms, `packages/otel` sends traces and metrics, `packages/mcp` speaks the Model Context Protocol, `packages/a2a` speaks the Agent2Agent protocol, `packages/acp` connects agents to editors, `packages/voice` lets people talk with agents, and `packages/skills` reads `SKILL.md` files.
- `tooling/tsconfig`: the shared TypeScript config.
- `tooling/contract`: test cases that every store, cache, set of events, set of keywords, set of vectors and archive must pass. The tests of `packages/postgres` and `packages/redis` need Docker, or a server at `POSTGRES_URL` and `REDIS_URL`. They start one with Testcontainers, whose own container (Ryuk) removes it when the process ends, however it does. Those of `packages/sandbox` always need Docker, and Testcontainers does not know the containers that the package makes: they are named `lyen-test-<process>-…`, and `guard` in `packages/sandbox/test/leftovers.ts` removes them. The cases for sandboxes are in the package itself, so that users can run them too. The tests of `packages/browser` need the Chromium of Playwright: `pnpm --filter @lyen/browser exec playwright-core install --only-shell chromium`.
- `tooling/providers`: the APIs of model providers as local servers, which refuse what the real ones refuse. No test calls a real one.
- `tooling/scenarios`: whole apps that talk to those servers, in processes that are killed and started again.
- `examples/*`: private programs that use the packages as a consumer would. Those with a model need `OPENAI_API_KEY`. `tooling/scenarios` runs each of them against a local server.
- `site/`: the documentation, made with Astro and Starlight. Its pages come from `site/guides`, READMEs, examples and TSDoc. GitHub Pages shows the newest stable release.
- `docs/design.md`: how everything of Lyen looks.
- `.github/workflows`: `ci` checks a pull request and puts its packages on `pkg.pr.new`, `release` publishes, `promote` merges `beta` into `main`, and `docs` publishes the site. The job `preview` of `ci` is only a help, so never make it required.
- `scripts/pack.ts`: checks the packed packages with `publint`, installs them outside the workspace and tests that.
- `scripts/speed.ts`: runs the cases of `scripts/cases.ts` with the built packages and with `latest` from npm, and fails if one takes more than 1.5 times as long.
- `scripts/release.ts`: writes the next version and its changelogs, for `release`. GitHub makes the text of a release from the titles of the merged pull requests, grouped by label as `.github/release.yml` says.
- `.claude/skills/`: agent skills. `.agents/skills` is a symlink to it.
- `docs/adr/`: why larger decisions were made. `docs/scope.md`: what Lyen does not do, and the rules behind its API. Read both before proposing a feature or changing something that looks odd.
- `.claude/execution/PROGRESS.md` and `.local/`: local notes, ignored by Git. They hold what was done, how it was proven, and the decisions made, and `.local/mastra.md` has the order of work. They may be missing in a fresh clone. Everything in `docs/` is committed.

## Skills

Read `lyen-style` before writing or reviewing any code here. It wins over every other skill. Then read the one that fits:

- `lyen-work`: build one target, with a script that checks a package.
- `lyen-test`: where a test belongs, and how to find the cause of one that fails sometimes.
- `lyen-merge`: hand work to subagents, review it and merge it.
- `lyen-runtime`: what must stay true so that runs can pause, crash and go on.
- `lyen-adapter`: add a package or a backend.
- `lyen-docs`: write, check and publish the documentation.
- `lyen-design`: change how the site, the logo or a picture looks.
- `lyen-boundary`: connect to anything outside, run code, or keep customers apart.

The general ones are `codebase-design`, `domain-modeling`, `pnpm`, `turborepo` and `vitest`. After updating a third-party skill, run `pnpm format`.

## Core rules

- Core has no runtime dependencies, except the types-only `@standard-schema/spec`. It never imports a validator, database, vendor or model SDK.
- `tsrs` is the only compiler, and `typescript` is an alias of it. Upgrade both to the same exact version. Never call `tsc`, and never add the real `typescript` or `oxlint-tsgolint`.
- Every external dependency uses `catalog:`, and every internal one uses `workspace:`. pnpm does not reject a version typed by hand, so check the diff.
- Each package has one `tsconfig.json`. `isolatedDeclarations` is on in `packages/*` and off in `examples/*`.
- Import with absolute paths (`#src/tool`), never relative ones. Import Node's own modules with the `node:` prefix.
- Each test file has exactly one root `describe`.
- No default exports, except in tool configs.
- Everything with an `id` needs a `name` and a `description` too, and ids are unique in an app.
- The type of an adapter (store, cache, events, vectors, keywords, archive) and its version in memory are in core. Each real backend is a package.
- Only Zod and ArkType are supported validators.
- Write tool configs in TypeScript when the tool supports it.
- Never weaken a type, skip a test or disable a lint rule to get a green run. A rule that is off in `oxlint.config.ts` needs a written reason.
- Commit IDs are SHA-256, so 64 characters long. Never assume 40.
- Work goes to the branch `beta`, then `main`, with merge commits. Both take changes only through a pull request. A push to one of them that brings a new changeset releases all packages to the channel `beta` or `latest`. The owner approves each release, first on npm and then on GitHub. Read `RELEASING.md` before you push there. `beta` gets to `main` with the workflow `promote`. Never publish to npm, set a version or edit a changelog by hand.
- The owner makes the first release of a new package by hand, before it is merged into `beta`, because no workflow can do that.

## Not part of Lyen

A server or REST API, auth, deployers, a studio, a logger, and workflows made from data at runtime. `docs/scope.md` has the whole list with reasons. Users build an API on Lyen, handle auth there, and pass a Pino logger as `log`.

## Add a package

1. Create it only when there is real code for it. Adapters depend on core, never the reverse.
2. Copy the config files and scripts of `packages/core`, and name it `@lyen/<name>`. Give it its own `description`, `keywords`, `homepage` and `repository.directory`.
3. Set `sideEffects: false`, ESM only, and export only from `src/index.ts`. `files` lists exactly what is published: `dist`, `README.md` and `LICENSE`, next to `package.json`. `pnpm check:pack` fails on anything else. tsdown writes `exports`.
4. Add dependencies with `pnpm add`. For a workspace package, write `workspace:*`.
5. Add type tests, runtime tests, a README that begins with the note about active development, and a changeset, and add it to `scripts/pack.ts`.

## How to work: one target at a time

Split the work into targets that each fit in one reviewable commit. Start one only when the previous one is proven.

1. **Plan:** write the goal and its proof in `PROGRESS.md`.
2. **Test first:** write the test and see it fail for the right reason.
3. **Build:** write only what this target needs.
4. **Verify:** run the proof and every check that already passed. Read the real output.
5. **Review:** reread the diff against the checklist at the end of `lyen-style`.
6. **Record:** update `PROGRESS.md`, and this file in the same commit if a package, command, rule or decision in it changed. Then commit the work.

Subagents that write code work in a separate git worktree. Review the diff, rebase it onto `beta`, merge it with `--ff-only`, and run every check again before the next one.

After three failed attempts at the same problem, stop and report what you tried, the exact error and the likely cause. When resuming, read `PROGRESS.md` and rerun the last proof first.

Commit with `git commit -s -S` and Conventional Commits, without co-author or attribution lines. Git hooks lint, format and typecheck on commit, and run every check on push.

## When an agent finds a bug

1. **Report it first:** what goes wrong, for whom, and how it was seen. Do not fix it yet, even if the fix is small.
2. **Fix it only after the owner has agreed.** A mistake in work that is not committed yet is part of that work, and needs no question.
3. **Write the test first,** and see it fail because of the bug. Cover the cases around it too, not only the one that was seen.
4. **Call it fixed only when that test passes** and every check does. Say which test proves it. A change of code without a test is not a fix.

The test stays, so that the bug cannot come back unnoticed. If a bug cannot be tested, say so and why, and do not call it fixed. `lyen-test` says how to write such a test.

## Definition of done

- Each fixed bug has a test that failed before the fix.
- Every check passes, and a second run is fully cached.
- The examples run, and `pnpm check:pack` and `pnpm check:speed` pass.
- New public API has type tests for success and failure, runtime tests, TSDoc and a place in a guide.
- A change that users will notice has a changeset.
