# @lyen/acp

## 0.1.0-alpha.3

### Minor Changes

- 81276bc: Use an agent of your app in editors that speak version 1 of the Agent Client Protocol, such as Zed. `createServer` talks to an editor over the input and output of your program. People see the text and the tools while the agent works, approve tools, answer questions, cancel, and go on with old sessions. What an editor sends is checked, and several people are kept apart.

### Patch Changes

- b635425: `app.stop` also stops a queued run whose process crashed. Before, it rejected with a `NotFoundError`, and a run with tries left started again later. It now waits until no process can be working on the run, at most as long as the `lease` of its worker. A worker that takes the run over in the meantime stops it, and so does a process that is alive but cannot be reached, for example without `events`. Over A2A, such a task can now be canceled.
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
