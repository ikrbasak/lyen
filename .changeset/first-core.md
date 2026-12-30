---
'@lyen/core': minor
---

First release: tools, agents and workflows that declare the clients they need, and get them fully typed.

- **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent`, `workflow` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
- **Agents.** Structured output, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
- **Workflows.** Steps, parallel work, branches, loops, lists, waits and questions, with the data typed from one stage to the next. `mermaid` draws them. A workflow is a tool too.
- **Per-run context.** List a dependency such as the signed-in user in `context`, and each run that needs it must pass it. Instructions, model choice, approval and every tool see the input, the dependencies and the run's id and path.
- **People in the loop.** `ask` pauses a run until someone answers, and `approve` asks before a tool runs, always or depending on the input. `app.resume` continues the run, even in another process that shares the store.
- **Control over running work.** `app.nudge` sends a message to an agent while it works, `app.stop` ends a run and keeps its progress, and `app.continue` goes on after a stop, a failure, a limit or a crash without repeating what finished.
- **Reliable runs.** Retries that repeat only what failed, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
- **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
- **Your choice of validator.** Works with Zod and ArkType, and depends on neither.
