---
'@lyen/core': minor
---

First release: tools and agents that declare the clients they need, and get them fully typed.

- **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
- **Agents.** Structured output, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
- **People in the loop.** `ask` pauses a run until someone answers, and `approve: true` asks before a tool runs. `app.resume` continues the run, even in another process that shares the store.
- **Reliable runs.** Retries, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
- **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
- **Your choice of validator.** Works with Zod and ArkType, and depends on neither.
