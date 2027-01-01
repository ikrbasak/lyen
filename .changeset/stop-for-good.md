---
'@lyen/core': minor
'@lyen/a2a': patch
'@lyen/acp': patch
---

`app.stop` also stops a queued run whose process crashed. Before, it rejected with a `NotFoundError`, and a run with tries left started again later. It now waits until no process can be working on the run, at most as long as the `lease` of its worker. A worker that takes the run over in the meantime stops it, and so does a process that is alive but cannot be reached, for example without `events`. Over A2A, such a task can now be canceled.
