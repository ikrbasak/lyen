---
name: lyen-runtime
description: What must stay true in the Lyen runtime so that runs can pause, crash, resume and replay. Use before changing anything in packages/core/src/agent, run, worker, workflow or memory, when adding an agent option or a kind of event, and when debugging a run that repeats work, loses progress or behaves differently after a resume.
---

# What a run relies on

Agents, workflows and graphs are all tools. So a feature of tools, such as approval, retry, cache or streaming, should work for all of them, and a new one should not need a special case.

## Going on after a stop

A run pauses by throwing `SuspendedError` with its state, and goes on by running again from the start with that state. A crash is the same without the throw. This gives the rules:

- **What comes next follows from the saved state alone.** `loop` looks at the last message and nothing else. A variable in memory that changes what happens next is a bug after a crash.
- **What the model sees follows from the messages.** `hide` in `agent/hidden.ts` works out which tools are visible from the conversation. Do not save visibility separately.
- **Save before you go on.** A step that was paid for, or that changed something outside, is saved before the next one begins.
- **A new status has a new time.** Write it with `saved.turn`. `saved.write` keeps the time, for everything else that changes in a record. `prune` and `app.answer` rely on it.
- **Choices are made once.** Anything that may turn out differently the second time (a random number, the time, a version, a remote list) goes through `step`, or into `State`.
- **Steps are matched by order,** so they must come in the same order each time.
- **Work can happen twice.** A crash between doing and saving repeats it. Give outside systems a stable key, such as `call.id`, and say so in the docs.
- **An answer belongs to one call.** It is passed on only to the call that was paused.
- **State from an older version must still load.** New fields in `State` are optional.

State must be plain data. Wrap a finished piece in `item(...)` when it is made: each save then writes only what is new. Never change a piece after that, because the change would not be saved. A list or record that grows with the run is a `book(...)`, changed only with `put`, so that each save writes only what was added. `State` is saved as a whole, also with background calls (`agent/crew.ts`), so no part may save alone and overwrite the others.

## Signals, errors and events

- Pass `signal` to everything that waits, and stop when it aborts. Work that outlives its timeout must not write.
- `SuspendedError` is not a failure. A `catch` around a tool lets it through, and retries, hooks, traces and `fail` events ignore it.
- What the model can repair is a failed result for it. What it cannot repair rejects the run.
- Text that a guard on the output has not seen must not reach a stream.
- `emit`, `trace`, `cache`, `store` and `save` can be undefined. A run without them must work and stay fast.
- Tokens of every model call count in `usage` and in the limits, also of judges and summaries.

## Adding an option to an agent

Go through this list, because most bugs so far were in pairs of features:

- [ ] Works after `ask` and `approve`, after a crash, and with `continue`, `nudge` and `stop`.
- [ ] Works with `search`, `skills`, `extra`, `hosted`, `hooks`, `background`, `goal`, `cached`, `output`, `guards`, `memory` and `plan`, or the docs say why not.
- [ ] A subagent behaves the same as an outer agent.
- [ ] Names of tools stay unique, whatever adds them. The check is in `outfit` in `agent/extra.ts`.
- [ ] Its needs are part of the type, so a missing dependency fails at `start`.
- [ ] What it does shows in events and traces.
- [ ] Without the option nothing is allocated and nothing gets slower.

## Workers

Several processes use one store. Use the atomic `add` of the store instead of reading and then writing. A lease can run out while its owner still works, so what an old owner writes must do no harm. Tests with two workers on one store find most mistakes.
