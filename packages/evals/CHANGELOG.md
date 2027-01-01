# @lyen/evals

## 0.1.0-alpha.3

### Patch Changes

- Updated dependencies [eda30ac]
- Updated dependencies [20fa9d9]
- Updated dependencies [ebf4b47]
- Updated dependencies [d85f153]
- Updated dependencies [3fbe34f]
- Updated dependencies [666129d]
- Updated dependencies [20fa9d9]
- Updated dependencies [9b4b7d5]
- Updated dependencies [b635425]
  - @lyen/core@0.1.0-alpha.3

## 0.1.0-alpha.2

### Patch Changes

- Updated dependencies
  - @lyen/core@0.1.0-alpha.2

## 0.1.0-alpha.1

### Patch Changes

- Updated dependencies [8c05a16]
  - @lyen/core@0.1.0-alpha.1

## 0.1.0-alpha.0

### Minor Changes

- 8a5cdc6: First release: run agents, workflows and tools on a list of cases and score the results by rule, by meaning, by the tools that were called, or with a model as the judge. Set a minimum for each score, repeat cases, print a table, and compare two reports to find what got worse.

  - **Live runs.** `createMonitor` scores a share of the real runs in the background. Pass it to `app.watch`.
  - **Saved cases.** `createDataset` keeps cases in any store, checks them with a schema, and keeps every version.
  - **Conversations.** `converse` holds a whole conversation with an agent, and `actor` lets a model play the user.
  - **Feedback.** `createFeedback` keeps ratings, comments and corrections of users in any store. List them with filters, and turn corrected answers into cases.

### Patch Changes

- Updated dependencies [d9f1699]
  - @lyen/core@0.1.0-alpha.0
