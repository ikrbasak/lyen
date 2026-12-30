# Progress

How this file works: each target gets a goal, a proof, a result and the decisions made. When resuming, rerun the last proof first.

## Target 1: repository and tool versions

- **Goal:** SHA-256 repository, `.gitignore`, and mise, Node and pnpm pinned and locked.
- **Proof:** `git rev-parse --show-object-format` prints `sha256`; the `git check-ignore` checks pass; `mise install --locked` succeeds and versions match the pins.
- **Result:** done. Node 26.15.1 and pnpm 12.31.0, locked for Linux and macOS on x64 and arm64.
- **Decisions:**
  - The repository already existed with one signed commit, so it was kept.
  - mise writes its lockfile to `.config/mise/mise.lock`.
  - `lockfile_platforms` lists the four platforms, so a plain `mise lock` always covers them.

## Target 2: skills

- **Goal:** five third-party skills installed and read, `lyen-style` created, all linked for Claude Code.
- **Proof:** six folders in `.agents/skills/`, and every link in `.claude/skills/` resolves to a `SKILL.md`.
- **Result:** done. Every installed file was read. None asks for secrets, hides instructions or strays from its purpose, so none was removed.
- **Decisions:**
  - Changed on request: the real files live in `.claude/skills/`, and `.agents/skills` is a single symlink to it, so the two cannot drift. The skills CLI was tested through the link and still installs correctly.
  - Changed on request: this file lives in `.claude/execution/`, not at the root.
  - Known mistakes in the installed skills, left uncorrected: the `vitest` skill uses `tsc` and a `vitest typecheck` command (use `tsrs` and `--typecheck.only`), and the `pnpm` skill's CI examples pin old versions.
  - `turborepo` only points to the docs bundled in `node_modules/turbo/docs`. Read those for the installed version.

## Target 3: workspace

- **Goal:** pnpm workspace with strict catalogs, Turborepo and a shared TypeScript base config.
- **Proof:** `pnpm install --frozen-lockfile` succeeds; a dependency missing from the catalog is rejected; `typescript` resolves to `tsrs` in `pnpm-lock.yaml`.
- **Result:** done. `"valibot": "catalog:"` without an entry fails with `ERR_PNPM_CATALOG_ENTRY_NOT_FOUND_FOR_SPEC`, and adding a version other than the catalog's fails with `ERR_PNPM_CATALOG_VERSION_MISMATCH`. The lockfile has `typescript` at `tsrs@7.1.0`.
- **Decisions:**
  - pnpm is pinned with `packageManager`, which takes an exact version.
  - Known gap: `catalogMode: strict` does not reject a version typed by hand into a `package.json`, and `pnpm add` of a new package adds it to the catalog. Review `package.json` changes for anything that is not `catalog:` or `workspace:`.
  - `tsrs --version` reports TypeScript 7.1.2 (tsrs 7.1.0).

## Target 4: almost empty core

- **Goal:** `@lyen/core` builds, typechecks, tests, lints and formats through Turborepo.
- **Proof:** every task passes; a deliberate type, lint, format, runtime test and type test error each fail, then are removed; a second run is fully cached.
- **Result:** done. All five errors failed their own task, `no-floating-promises` proved type-aware linting works through `tsrs`, and the rerun was 6/6 cached.
- **Decisions:**
  - Core has one `tsconfig.json`, on request (it started with two). `isolatedDeclarations` therefore covers tests and config files too, and Node's global types are visible in `src`; lint still rejects Node modules there.
  - The build is minified with shims and source maps, on request. `src` ships in the tarball so that the declaration maps lead somewhere.
  - `format:check` is one root task for the whole repository. Its inputs are the default (all tracked files), because explicit globs also matched `.turbo` logs and broke caching.
  - `skills.dirs: []` stops pnpm from linking agent skills shipped by dependencies (tsdown has some).
  - No package needs an install script, so there is no `allowBuilds`.
  - Vitest prints "Testing types with tsc and vue-tsc is an experimental feature". The text is fixed; the checker it runs is `tsrs`.

## Target 5: `tool()`

- **Goal:** `createKit<Deps>()` returns `tool`, with `input` and `deps` inferred from the schema and `needs`.
- **Proof:** type tests for inference, narrowed deps, empty `needs`, unknown keys and non-schema input; a runtime test that runs a tool alone with fake deps; one expected type broken on purpose fails `test:types`.
- **Result:** done. Tests were seen failing before the implementation.
- **Decisions:**
  - `tool` returns its definition unchanged, so a tool is a plain object.
  - `run` called directly takes the schema's output type and does not validate. Validation belongs to the app.
  - `@standard-schema/spec` is a regular dependency, not a dev one, because the published types import it.

## Target 6: `start()`

- **Goal:** `start({ tools, deps })` requires exactly what the tools need and returns an app that runs a tool by its key.
- **Proof:** type tests for the exact union, a missing, wrong or extra dep, empty needs, a tool from another kit, and typed input and result; runtime tests for parsed input, declared deps only, tool errors and unknown keys.
- **Result:** done. Tests were seen failing before the implementation.
- **Decisions:**
  - `app.run(key, input)` takes the schema's input type and returns the tool's own result type.
  - "Exactly the union" also means that an unneeded dep written inline is a compile error.
  - The compiler cannot link a tool looked up by key to its own types. `launch` therefore has a precise public overload over a plain body, instead of casts. The type tests cover the public signature.
  - Added on request: one root `describe` per test file and absolute imports only (`#src/*`, a native `imports` entry in `package.json`). Oxlint enforces both.

## Target 7: validation error and Standard Schema

- **Goal:** invalid input rejects with a typed error that carries the schema issues, for any Standard Schema validator.
- **Proof:** one test body runs with both a Zod and a Valibot schema: valid input is parsed, invalid input throws `ValidationError` and does not call `run`.
- **Result:** done. Tests were seen failing before the implementation. Core imports neither library; both are dev dependencies.
- **Decisions:**
  - `ValidationError` has `tool` (the tool's id) and `issues`, and its message lists every issue.
  - Catalog versions are `^` ranges on request; `pnpm-lock.yaml` pins what is installed. `tsrs` and `typescript` stay exact, because both must be the same version.

## Target 8: example and packed tarball

- **Goal:** `examples/basic` uses core as a consumer would, and the packed tarball works outside the workspace.
- **Proof:** the example runs against `dist`; `pnpm check:pack` packs core, installs it with npm in a temporary folder, typechecks it with the official `typescript` package and runs it.
- **Result:** done. The consumer project typechecks with `skipLibCheck` off, under both `bundler` and `nodenext` resolution, and also emits declarations.
- **Decisions:**
  - Added on request: tool configs are TypeScript where the tool supports it (oxlint, oxfmt, tsdown, Vitest). Turborepo and Changesets only read JSON. mise and pnpm use TOML and YAML.
  - `scripts/pack.ts` pins the official `typescript` itself, because that package must stay out of the workspace.
  - The license is MIT, chosen by the owner. pnpm adds the root `LICENSE` to the tarball.

## Strict lint and formatting (added on request)

- **Goal:** lint as strictly as possible, and format every file.
- **Proof:** `oxlint` passes with every category at `error`; a cached `format:check` covers the whole repository.
- **Result:** done.
- **Decisions:**
  - All six oxlint categories are on, with eight plugins. `oxlint.config.ts` gives a reason for each rule that is off: it contradicts another rule, contradicts `lyen-style`, bans a language feature this codebase uses, or cannot be met.
  - oxfmt uses single quotes, semicolons and trailing commas everywhere, on request. The third-party skills are formatted too, so their text no longer matches the hashes in `skills-lock.json`. After updating a skill, run `pnpm format`.

## Target 9: CI, Changesets and documentation

- **Goal:** CI on every pull request, release notes through Changesets, and docs for people and agents.
- **Proof:** the six steps of the definition of done, run from a clean clone.
- **Result:** see "Clean clone run" below.
- **Decisions:**
  - CI actions are pinned by commit, and the mise version is pinned. `actions/checkout` 7 detects SHA-256 repositories.
  - `CLAUDE.md` is a symlink to `AGENTS.md`, on request.
  - Lefthook is installed by mise, on request, and its `postinstall` hook sets up the Git hooks. On commit: lint with fixes, format and typecheck. On push: every check.
  - Changesets publishes scoped packages as public. The first changeset is a minor bump for core. Nothing has been published.

## Clean clone run

All six steps passed on macOS arm64, from a fresh clone of `d9f1699`:

1. `mise install --locked`: Node 26.15.1 and pnpm 12.31.0. The tools were already in the local mise cache.
2. `pnpm install --frozen-lockfile`: 100 packages.
3. Every Turborepo check: 10 of 10 tasks.
4. The same command again: 10 of 10 cached.
5. `examples/basic` ran against the built core.
6. `pnpm check:pack`: the packed tarball is valid.

Not proven yet: the CI workflow passes actionlint but has never run, because the repository has no remote. Linux is untested.

# Feature parity with Mastra

Goal, set by the owner: everything Mastra offers, with a better developer experience, better quality and faster execution. A feature-by-feature comparison follows once the pieces exist.

| #   | Target                                                                                     | Package     |
| --- | ------------------------------------------------------------------------------------------ | ----------- |
| 10  | Tool context, typed errors, retries, timeouts, events, streaming, stores, pause and resume | core        |
| 11  | Models, agents, structured output, subagents                                               | core        |
| 12  | Workflows and their graph                                                                  | core        |
| 13  | Memory, skills, guardrails                                                                 | core        |
| 14  | Model adapter for AI SDK providers                                                         | ai-sdk      |
| 15  | Pino logging, OpenTelemetry tracing                                                        | pino, otel  |
| 16  | Evals                                                                                      | evals       |
| 17  | SQLite storage and vectors, RAG                                                            | sqlite, rag |
| 18  | MCP client and server, HTTP server                                                         | mcp, server |

Owner decisions: Zod and ArkType are the supported validators (both describe themselves as JSON Schema); durable execution is built in; every package has a README and full TSDoc.

## Target 10: running tools

- **Goal:** the shared base for tools, agents and workflows: context, cancellation, retries, timeouts, approval, events, streaming, storage, tracing, pause and resume.
- **Proof:** runtime tests for each, including a paused run that continues in a second app with the same store and does not repeat a finished `step`.
- **Result:** done.
- **Decisions:** see ADR 0001 and 0002. Core is split by concept: `tool`, `run` and `service`, and the tests mirror it.

## Target 11: models and agents

- **Goal:** agents with typed needs, structured output, subagents, model fallback, limits, streaming and approval.
- **Proof:** type tests that `start` asks for the deps of a tool two agents down; a runtime test that an approval two agents down pauses, resumes and repeats no model or tool call.
- **Result:** done.
- **Decisions:**
  - A model has one method, `stream`. There is one code path, and adapters stay small.
  - Tool errors go back to the model as failed results, so it can correct itself. Reaching a limit throws `LimitError`, so a cut-off answer is never mistaken for a full one.
  - `mockModel` ships in core, so users can test agents without a provider.

Next: target 12, workflows.
