# @lyen/core

## 0.1.0-alpha.2

### Patch Changes

- Released from GitHub Actions for the first time. The code is the same as in the version before.

## 0.1.0-alpha.1

### Minor Changes

- 8c05a16: Several people can talk in one conversation: `app.say` takes an `author`, and the model learns who said what in a form that nobody can fake in a text. `app.answer` takes the `time` of a pause, which `app.listen` now tells, so that a late answer cannot count for a later question. `takeLease` gives one of several processes the sole right to work on something.

## 0.1.0-alpha.0

### Minor Changes

- d9f1699: First release: tools, agents and workflows that declare the clients they need, and get them fully typed.

  - **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent`, `skill`, `guard`, `workflow`, `graph`, `topic` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
  - **Agents.** Structured output that can be shown while it is written, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
  - **Background tools.** Mark a tool, agent or workflow with `background`, and the agent goes on while it runs and reads the result when it is there. Calls survive a crash, can ask a person, and end with the run.
  - **Goals.** Give an agent a `goal`, and a model or a function of yours judges each answer. The agent goes on with what is missing, and the result says whether the goal was reached.
  - **Skills.** Instructions with their own tools, which an agent loads only when it needs them. Until then the model sees one line per skill, so prompts stay small.
  - **Tool search.** With `search`, an agent with very many tools shows the model only a few and lets it find the others by what they do, by words or by meaning.
  - **Tools of the provider.** With `hosted`, an agent uses what the provider of its model runs, such as a web search. The reply has the `sources` and the `files` that the model made.
  - **Pictures in results.** With `attach`, a tool shows a model pictures and other files next to its text.
  - **Guards.** Rules that block or change what people send, what an agent writes and what its tools return. Built in: personal data, prompt injection, moderation, length, hidden characters, and any rule a model can judge. Those that only refuse run at the same time, a guard can ask for another answer, and one that is `live` checks an answer while it is shown.
  - **Tools and skills for one run.** `extra` gives an agent more tools and skills for one run, such as those a customer has turned on. What they need is declared by the agent, so a missing client is still a compile error.
  - **Stored skills.** `createLibrary` keeps skills and instructions in a store, with versions. Activate one, go back, pin one, or try one on a share of your users, without a release. A run that has begun keeps its version.
  - **Hooks.** `before` and `after` run around each tool call of an agent. They can change the input or the result, block a call with a reason for the model, or keep an audit log.
  - **Long runs.** With `compact`, an agent replaces old, long results by short notes in what the model gets, and the model can read them again. If a model says that its context is full, the agent shortens more and asks again. With a `model`, older messages are summed up in the background before the limit is reached. What is saved stays whole.
  - **Memory.** Conversations, notes about a user, recall by meaning, and summaries of long conversations that are written after an answer, on top of any store and any vectors. `memory.threads` lists, names and branches conversations.
  - **Conversations.** `app.say` sends a message to a conversation instead of a run: it starts a run, joins the active one, interrupts it or waits, and there is never more than one at a time, in any number of processes. `app.listen` follows a conversation over all of its runs.
  - **Keywords.** `Keywords` finds texts by their words, in any language and next to `Vectors`, with an in-memory `createKeywords`.
  - **Workflows.** Steps, parallel work, branches, loops, lists, waits, questions and early exits, with the data typed from one stage to the next. `graph` is their shape as plain data. A workflow is a tool too.
  - **Graphs.** `graph` runs named tools, each as soon as the ones it waits for are done, with fan-out and conditions. Waiting for a node that does not exist, or reading a result you did not wait for, is a compile error.
  - **Per-run context.** List a dependency such as the signed-in user in `context`, and each run that needs it must pass it. Instructions, model choice, approval and every tool see the input, the dependencies and the run's id and path.
  - **People in the loop.** `ask` pauses a run until someone answers, and `approve` asks before a tool runs, always or depending on the input. `app.resume` continues the run, even in another process that shares the store, and `app.restart` goes back to an earlier step. Each save writes only what is new, however long the run is.
  - **Control over running work.** `app.nudge` sends a message to an agent while it works, `app.stop` ends a run and keeps its progress, and `app.continue` goes on after a stop, a failure, a limit or a crash without repeating what finished.
  - **Several processes.** With `events`, `app.stop` and `app.nudge` reach a run wherever it is active. `createStore`, `createCache` and `createEvents` live in memory, and any backend can take their place.
  - **Streams you can rejoin.** `app.follow` joins a run from any process, first with what has happened so far and then live, and stays through waits and new tries of a queued run.
  - **Background work, built in.** `app.queue` leaves a run to a worker, and `app.work` starts one, in any process that shares the store. `app.result` waits for what a queued run returns. It has delays, schedules that `app.crons` can change at any time, limits per tool, per customer and per minute that hold for all workers, retries with growing waits, sleeps that hold no process, and takes over from a process that is gone. No extra service is needed.
  - **Events.** `topic` defines a typed event and `app.send` sends it. `app.on` runs a tool for each one, and `wait` pauses a tool or workflow until the right one comes.
  - **Reliable runs.** Retries that repeat only what failed, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
  - **Cached results.** Give a tool `cache: { ttl, key }` and it reuses results for a while. The `key` is required, so one user never sees what was fetched for another by accident.
  - **Cost.** `priced` gives a model your prices. The reply then says what a run cost, and `limit.cost` ends an agent that gets too expensive.
  - **Cached answers.** `cached` wraps any model, so that the same request gets the same answer without asking the provider again. `key` keeps the answers of customers apart.
  - **One clear start.** `start` takes `agents`, `workflows`, `tools`, `deps` and your own Pino logger as `log`, and every line carries the tool and the run. Names and ids are unique, and `name` and `description` tell people what a thing is.
  - **Watch results.** `app.watch` calls a function with each finished run, for example to score it or to count tokens.
  - **Old data goes when you say so.** `prune` removes runs that failed or were stopped, results, events and cache entries by age, and `memory.prune` conversations with their vectors, in small steps, from a schedule or by hand.
  - **Ready and healthy.** `app.ready` says whether the app can take work, and `app.health` checks the store, cache, events, the memory of every agent and your own connections.
  - **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
  - **Your choice of validator.** Works with Zod and ArkType, and depends on neither.
