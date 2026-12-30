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
  - Known mistakes in the installed skills, left unedited so `skills-lock.json` hashes stay valid: the `vitest` skill uses `tsc` and a `vitest typecheck` command (use `tsrs` and `--typecheck.only`), and the `pnpm` skill's CI examples pin old versions.
  - `turborepo` only points to the docs bundled in `node_modules/turbo/docs`. Read those for the installed version.

Next: target 3, workspace.
