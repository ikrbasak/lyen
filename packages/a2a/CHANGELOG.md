# @lyen/a2a

## 0.1.0-alpha.3

### Minor Changes

- 81276bc: Use agents of other frameworks over version 1.0 of the Agent2Agent protocol, and offer your own to them. `createClient` makes a remote agent a tool: it streams, pauses the run with the questions of the agent, cancels its task when the run stops, and finds the task again after a crash. `createServer` answers web requests and describes the agent. Tasks stream, go on after a restart, ask the caller or wait for your side, and can be cancelled. Callers can be told at an address of theirs when a task changes.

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
