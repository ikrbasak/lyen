---
name: lyen-merge
description: How to hand Lyen work to subagents, review what they built and merge it into local alpha. Use when starting subagents in worktrees, when one reports that it is done, when rebasing or resolving conflicts between the branches, and when cleaning up worktrees.
---

# Hand out, review and merge

Subagents start with no memory of the conversation. A report says what someone believes they did, so the diff and the checks decide.

## Hand out

- Choose features that touch different files. Two that both change `src/agent/loop.ts` or `job.ts` will conflict, so name the files that others are working on.
- Run at most three at once. The tests start Docker containers, and memory runs out first.
- The brief needs: `lyen-work` and `lyen-style` to read first, the goal, the targets in order, the features it must work together with, the decisions of the owner that apply, and what is out of scope.
- State open design questions as questions. Ask for a decision and its reason.
- They may commit on the branch of the worktree. They never push, publish, merge or start more agents.

## Review

Read the whole diff against `alpha`, not only the report:

1. Does it do what was asked, with the smallest public API? Remove exports nobody needs.
2. Do the tests prove it? Look for a missing crash, abort, error or type failure case.
3. `any`, casts, disabled rules, skipped tests, new dependencies, typed versions instead of `catalog:`.
4. The checklists of `lyen-runtime`, `lyen-adapter` or `lyen-boundary`, whichever applies.
5. README, changeset, TSDoc and `AGENTS.md` say what the code does now, including its limits.

Send problems back to the same agent while it still knows the work.

## Merge

One branch at a time, the one with the most conflicts for others first:

1. In the worktree: `git rebase -S alpha`.
2. In a conflict keep the intent of both sides. Text in a README or changeset usually needs both. In code, first find out what each side moved: taking one side can bring back code that the other replaced.
3. Look for conflicts that Git cannot see. Two features can each be right and wrong together, for example two sources of tools that each check names only among themselves. Add a test for the pair.
4. Run every check, `pnpm turbo run start`, `pnpm check:pack` and `pnpm check:speed` in the worktree.
5. In the checkout of `alpha`, which must be clean: `git merge --ff-only <branch>`.
6. Rebase the next branch onto the new `alpha`, and check it again. Its old green run no longer counts.

Never push. That needs its own request from the owner, and goes to a branch with a pull request against `alpha`, because GitHub refuses a push to `alpha` itself.

## After it

- Update `PROGRESS.md` and the order of work in `.local/mastra.md`: goal, proof, decisions, known limits.
- Before `git worktree remove`, look at `git status --short` and `git log alpha..HEAD` there. Both must be empty. Then `git branch -d`, never `-D`.
- Tell the owner what is new for users and its limits, not how the merge went.
