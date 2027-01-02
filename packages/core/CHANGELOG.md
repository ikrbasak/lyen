# @lyen/core

## 0.3.0-alpha.1

### Minor Changes

- [#15](https://github.com/ikrbasak/lyen/pull/15) [`93ce7d2`](https://github.com/ikrbasak/lyen/commit/93ce7d2266203b21b31c2c4ff8cfb31ebeaf9e5b2cf5ff8a9a69e2d3d4377291) - More of what an interface of your own needs:

  - `app.named(name)` finds a tool, agent or workflow by a name that is only known while the app runs, and runs, queues, answers, follows or restarts it. The input is checked against its schema.
  - `app.about(name)` tells the models, instructions, guards, limits and answer of an agent, and the input of every part.
  - `memory.notes` reads, corrects and removes what agents have noted about a person, and `memory.threads.all()` lists the conversations of everyone.
  - `app.crons.run(id)` queues the run of a schedule now, `app.crons.get(id)` reads one schedule, and both it and `list` have the `last` time with its run. The runs of schedules have the label `cron`, also in traces.
  - `monitor.get(run)` reads the scores of one run. Scores from before this version are only in `list`.

- [#15](https://github.com/ikrbasak/lyen/pull/15) [`df8248a`](https://github.com/ikrbasak/lyen/commit/df8248aecc6bde52f81427644da6a012c9b7b8e87aaf32214df4e0bb0de155e3) - What an interface of your own needs to know about an app:

  - `app.list()` names all agents, workflows, graphs and tools, and `app.about(name)` describes one of them: its input as JSON Schema, what it needs, what it is made of, and its graph.
  - `app.runs()` takes a `name`, one or several `status`, and `first` and `after` to read some at a time.

- [#15](https://github.com/ikrbasak/lyen/pull/15) [`07b21a4`](https://github.com/ikrbasak/lyen/commit/07b21a4ef0c2cd8c75d2e68626c96f66ff02e7b5d58ec51e5ea903837829ed52) - A history of all runs, also those that have ended: `createHistory({ archive: db.archive, log })`, given to `start` as `history`.

  - `history.list`, `get`, `count` and `totals` find runs by name, status, user, conversation, labels and time, show every step of one, and add up calls, failures, times, tokens and cost.
  - It is in tables of its own in the database that the app has, or in another one. Redis has none.
  - What runs got and returned is only kept with `content`, which can also change each text first.
  - Old runs go after 30 days, or after `keep`.

### Patch Changes

- [#15](https://github.com/ikrbasak/lyen/pull/15) [`978132f`](https://github.com/ikrbasak/lyen/commit/978132fd831a36d59164cde0e0e9d5ccdf5b26bbde1012e01df30145f6eef67d) - The `time` of a saved run is now always when its status last changed, as documented. A queued run kept its old time when it began, was stopped, was answered, was interrupted by a message or got another try. So `prune` could remove a run that had only just been stopped.

## 0.3.0-alpha.0

### Patch Changes

- [#14](https://github.com/ikrbasak/lyen/pull/14) [`4d0fefb`](https://github.com/ikrbasak/lyen/commit/4d0fefbd195f977a1d4518076863e05cb7ea2b3897df70d5572cc9fd4aba7db7) - A dependency behind a getter is now read only by runs that need it, also if they have a `context`. Before, each run with a `context` read all of them, which could open connections that nothing used.

## 0.2.0

### Minor Changes

- [#9](https://github.com/ikrbasak/lyen/pull/9) [`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996) - Three more guards: `personal` lets a model find names and addresses and hides them, `confidential` blocks answers that quote a text such as the instructions, and `language` lets only some languages through.

- [#11](https://github.com/ikrbasak/lyen/pull/11) [`4778cf2`](https://github.com/ikrbasak/lyen/commit/4778cf2b44c1e5eda9d7ae30749049a34e984bcfd789fe97083200a89a57391c) - What a provider warns about, such as a `temperature` that the model ignores, is now in the log of the app. `reasoning` can also be `xhigh` and `max`, and `realtime` takes a `person` for the safety checks of OpenAI. The examples no longer use models that were shut down.

- [#9](https://github.com/ikrbasak/lyen/pull/9) [`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996) - Label runs with `tags`, such as the plan of a customer or an experiment. `run`, `stream`, `queue` and `say` take them, tracers get them for every span, and `@lyen/otel` sends them as `lyen.tag.<name>`.

### Patch Changes

- [#13](https://github.com/ikrbasak/lyen/pull/13) [`8c56413`](https://github.com/ikrbasak/lyen/commit/8c5641384956d0718e780b625c8ca3eb4a22c89f966261c4edb7857ec5f2500d) - `app.listen` no longer misses a message and its answer when it looks at the moment in which another process starts the run for it.

## 0.1.0

### Minor Changes

- [`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1) - Keep in a conversation only what a person got of an answer. Abort a run with a `CutError` that has this text, or call `memory.threads.cut` after the run.

- [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756) - First release: tools, agents and workflows that declare the clients they need, and get them fully typed.

  - **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent`, `skill`, `guard`, `workflow`, `graph`, `topic` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
  - **Agents.** Structured output that can be shown while it is written, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
  - **Background tools.** Mark a tool, agent or workflow with `background`, and the agent goes on while it runs and reads the result when it is there. Calls survive a crash, can ask a person, and end with the run.
  - **Goals.** Give an agent a `goal`, and a model or a function of yours judges each answer. The agent goes on with what is missing, and the result says whether the goal was reached.
  - **Skills.** Instructions with tools, which an agent loads only when it needs them. Until then the model sees one line per skill, so prompts stay small.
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
  - **Keywords.** `Keywords` finds texts by the words, in any language and next to `Vectors`, with an in-memory `createKeywords`.
  - **Workflows.** Steps, parallel work, branches, loops, lists, waits, questions and early exits, with the data typed from one stage to the next. `graph` is the shape of a workflow as plain data. A workflow is a tool too.
  - **Graphs.** `graph` runs named tools, each as soon as the ones it waits for are done, with fan-out and conditions. Waiting for a node that does not exist, or reading a result you did not wait for, is a compile error.
  - **Per-run context.** List a dependency such as the signed-in user in `context`, and each run that needs it must pass it. Instructions, model choice, approval and every tool see the input, the dependencies and the run's id and path.
  - **People in the loop.** `ask` pauses a run until someone answers, and `approve` asks before a tool runs, always or depending on the input. `app.resume` continues the run, even in another process that shares the store, and `app.restart` goes back to an earlier step. Each save writes only what is new, however long the run is.
  - **Control over running work.** `app.nudge` sends a message to an agent while it works, `app.stop` ends a run and keeps its progress, and `app.continue` goes on after a stop, a failure, a limit or a crash without repeating what finished.
  - **Several processes.** With `events`, `app.stop` and `app.nudge` reach a run wherever it is active. `createStore`, `createCache` and `createEvents` live in memory, and any backend can take the place of these.
  - **Streams you can rejoin.** `app.follow` joins a run from any process, first with what has happened so far and then live, and stays through waits and new tries of a queued run.
  - **Background work, built in.** `app.queue` leaves a run to a worker, and `app.work` starts one, in any process that shares the store. `app.result` waits for what a queued run returns. It has delays, schedules that `app.crons` can change at any time, limits per tool, per customer and per minute that hold for all workers, retries with growing waits, sleeps that hold no process, and takes over from a process that is gone. No extra service is needed.
  - **Events.** `topic` defines a typed event and `app.send` sends it. `app.on` runs a tool for each one, and `wait` pauses a tool or workflow until the right one comes.
  - **Reliable runs.** Retries that repeat only what failed, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
  - **Cached results.** Give a tool `cache: { ttl, key }` and it reuses results for a while. The `key` is required, so one user never sees what was fetched for another by accident.
  - **Cost.** `priced` gives a model your prices. The reply then says what a run cost, and `limit.cost` ends an agent that gets too expensive.
  - **Cached answers.** `cached` wraps any model, so that the same request gets the same answer without asking the provider again. `key` keeps the answers of customers apart.
  - **One clear start.** `start` takes `agents`, `workflows`, `tools`, `deps` and your own Pino logger as `log`, and every line carries the tool and the run. Names and ids are unique, and `name` and `description` tell people what a thing is.
  - **Watch results.** `app.watch` calls a function with each finished run, for example to score it or to count tokens.
  - **Old data goes when you say so.** `prune` removes runs that failed or were stopped, results, events and cache entries by age, and `memory.prune` conversations with the vectors, in small steps, from a schedule or by hand.
  - **Ready and healthy.** `app.ready` says whether the app can take work, and `app.health` checks the store, cache, events, the memory of every agent and your own connections.
  - **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
  - **Your choice of validator.** Works with Zod and ArkType, and depends on neither.

- [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439) - Graphs, lists and tools can have thousands of parts. Each save now writes only what is new, and not all results so far, so the time and the size grow with the number of parts and no longer with its square. A graph of 4,000 nodes in a row takes 0.1 seconds instead of 7, and 4,000 parallel parts that save progress no longer run out of memory. Building long graphs and workflows is as fast.

  Progress that an earlier version saved still works. The other way around it does not: a process with an earlier version cannot go on with a run that this version has saved. It reports that the progress is incomplete and leaves the run alone, so update all workers that share a store.

- [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6) - `app.peek` says how one run is doing, without waiting for it and without reading all others. When a run goes on in another process, its `signal` now aborts with a `MovedError`, so a tool can tell that from being stopped.

- [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d) - Use the speech and transcription models of AI SDK providers. `speaker` turns text into sound, and `listener` turns a recording into text, also while the person still talks. The types, `Speaker` and `Listener`, are in `@lyen/core`, so you can also write your own.

- [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09) - `app.stop` also stops a queued run whose process crashed. Before, it rejected with a `NotFoundError`, and a run with tries left started again later. It now waits until no process can be working on the run, at most as long as the `lease` of its worker. A worker that takes the run over in the meantime stops it, and so does a process that is alive but cannot be reached, for example without `events`. Over A2A, such a task can now be canceled.

- [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459) - Several people can talk in one conversation: `app.say` takes an `author`, and the model learns who said what in a form that nobody can fake in a text. `app.answer` takes the `time` of a pause, which `app.listen` now tells, so that a late answer cannot count for a later question. `takeLease` gives one of several processes the sole right to work on something.

### Patch Changes

- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - An agent with an `output` stops with an error when the provider of its model filtered the answer. It asked again until its limit of steps before, and paid for each.

- [`d4670eb`](https://github.com/ikrbasak/lyen/commit/d4670eb067370368bcf52016d862636f193949cc6287ef5ed3e915bd89c38531) - Released from GitHub Actions for the first time. The code is the same as in the version before.

- [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad) - Load more than twice as fast. What cuts Chinese, Japanese and Thai texts into words is now made when it is first needed.

- [#1](https://github.com/ikrbasak/lyen/pull/1) [`582f6be`](https://github.com/ikrbasak/lyen/commit/582f6be90d15ee4917010558a57c57baec8df9b4d0df4b5a8d54a777fd882221) - The READMEs and the descriptions in the types are written more plainly, and the changelogs link to the commits.

- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - `retry` waits as long as the server of a model asks for in a `retry-after` header, if that is longer than `delay`, up to one minute. Until now all tries could be used up before a rate limit was over.

- [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d) - A function with the return type `App<...>` can return the result of `start` directly. Before, the compiler could say that a name was used more than once although it was not.

## 0.1.0-beta.0

### Minor Changes

- [`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1) - Keep in a conversation only what a person got of an answer. Abort a run with a `CutError` that has this text, or call `memory.threads.cut` after the run.

- [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756) - First release: tools, agents and workflows that declare the clients they need, and get them fully typed.

  - **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent`, `skill`, `guard`, `workflow`, `graph`, `topic` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
  - **Agents.** Structured output that can be shown while it is written, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
  - **Background tools.** Mark a tool, agent or workflow with `background`, and the agent goes on while it runs and reads the result when it is there. Calls survive a crash, can ask a person, and end with the run.
  - **Goals.** Give an agent a `goal`, and a model or a function of yours judges each answer. The agent goes on with what is missing, and the result says whether the goal was reached.
  - **Skills.** Instructions with tools, which an agent loads only when it needs them. Until then the model sees one line per skill, so prompts stay small.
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
  - **Keywords.** `Keywords` finds texts by the words, in any language and next to `Vectors`, with an in-memory `createKeywords`.
  - **Workflows.** Steps, parallel work, branches, loops, lists, waits, questions and early exits, with the data typed from one stage to the next. `graph` is the shape of a workflow as plain data. A workflow is a tool too.
  - **Graphs.** `graph` runs named tools, each as soon as the ones it waits for are done, with fan-out and conditions. Waiting for a node that does not exist, or reading a result you did not wait for, is a compile error.
  - **Per-run context.** List a dependency such as the signed-in user in `context`, and each run that needs it must pass it. Instructions, model choice, approval and every tool see the input, the dependencies and the run's id and path.
  - **People in the loop.** `ask` pauses a run until someone answers, and `approve` asks before a tool runs, always or depending on the input. `app.resume` continues the run, even in another process that shares the store, and `app.restart` goes back to an earlier step. Each save writes only what is new, however long the run is.
  - **Control over running work.** `app.nudge` sends a message to an agent while it works, `app.stop` ends a run and keeps its progress, and `app.continue` goes on after a stop, a failure, a limit or a crash without repeating what finished.
  - **Several processes.** With `events`, `app.stop` and `app.nudge` reach a run wherever it is active. `createStore`, `createCache` and `createEvents` live in memory, and any backend can take the place of these.
  - **Streams you can rejoin.** `app.follow` joins a run from any process, first with what has happened so far and then live, and stays through waits and new tries of a queued run.
  - **Background work, built in.** `app.queue` leaves a run to a worker, and `app.work` starts one, in any process that shares the store. `app.result` waits for what a queued run returns. It has delays, schedules that `app.crons` can change at any time, limits per tool, per customer and per minute that hold for all workers, retries with growing waits, sleeps that hold no process, and takes over from a process that is gone. No extra service is needed.
  - **Events.** `topic` defines a typed event and `app.send` sends it. `app.on` runs a tool for each one, and `wait` pauses a tool or workflow until the right one comes.
  - **Reliable runs.** Retries that repeat only what failed, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
  - **Cached results.** Give a tool `cache: { ttl, key }` and it reuses results for a while. The `key` is required, so one user never sees what was fetched for another by accident.
  - **Cost.** `priced` gives a model your prices. The reply then says what a run cost, and `limit.cost` ends an agent that gets too expensive.
  - **Cached answers.** `cached` wraps any model, so that the same request gets the same answer without asking the provider again. `key` keeps the answers of customers apart.
  - **One clear start.** `start` takes `agents`, `workflows`, `tools`, `deps` and your own Pino logger as `log`, and every line carries the tool and the run. Names and ids are unique, and `name` and `description` tell people what a thing is.
  - **Watch results.** `app.watch` calls a function with each finished run, for example to score it or to count tokens.
  - **Old data goes when you say so.** `prune` removes runs that failed or were stopped, results, events and cache entries by age, and `memory.prune` conversations with the vectors, in small steps, from a schedule or by hand.
  - **Ready and healthy.** `app.ready` says whether the app can take work, and `app.health` checks the store, cache, events, the memory of every agent and your own connections.
  - **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
  - **Your choice of validator.** Works with Zod and ArkType, and depends on neither.

- [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439) - Graphs, lists and tools can have thousands of parts. Each save now writes only what is new, and not all results so far, so the time and the size grow with the number of parts and no longer with its square. A graph of 4,000 nodes in a row takes 0.1 seconds instead of 7, and 4,000 parallel parts that save progress no longer run out of memory. Building long graphs and workflows is as fast.

  Progress that an earlier version saved still works. The other way around it does not: a process with an earlier version cannot go on with a run that this version has saved. It reports that the progress is incomplete and leaves the run alone, so update all workers that share a store.

- [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6) - `app.peek` says how one run is doing, without waiting for it and without reading all others. When a run goes on in another process, its `signal` now aborts with a `MovedError`, so a tool can tell that from being stopped.

- [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d) - Use the speech and transcription models of AI SDK providers. `speaker` turns text into sound, and `listener` turns a recording into text, also while the person still talks. The types, `Speaker` and `Listener`, are in `@lyen/core`, so you can also write your own.

- [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09) - `app.stop` also stops a queued run whose process crashed. Before, it rejected with a `NotFoundError`, and a run with tries left started again later. It now waits until no process can be working on the run, at most as long as the `lease` of its worker. A worker that takes the run over in the meantime stops it, and so does a process that is alive but cannot be reached, for example without `events`. Over A2A, such a task can now be canceled.

- [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459) - Several people can talk in one conversation: `app.say` takes an `author`, and the model learns who said what in a form that nobody can fake in a text. `app.answer` takes the `time` of a pause, which `app.listen` now tells, so that a late answer cannot count for a later question. `takeLease` gives one of several processes the sole right to work on something.

### Patch Changes

- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - An agent with an `output` stops with an error when the provider of its model filtered the answer. It asked again until its limit of steps before, and paid for each.

- Released from GitHub Actions for the first time. The code is the same as in the version before.

- [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad) - Load more than twice as fast. What cuts Chinese, Japanese and Thai texts into words is now made when it is first needed.

- [#1](https://github.com/ikrbasak/lyen/pull/1) [`582f6be`](https://github.com/ikrbasak/lyen/commit/582f6be90d15ee4917010558a57c57baec8df9b4d0df4b5a8d54a777fd882221) - The READMEs and the descriptions in the types are written more plainly, and the changelogs link to the commits.

- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - `retry` waits as long as the server of a model asks for in a `retry-after` header, if that is longer than `delay`, up to one minute. Until now all tries could be used up before a rate limit was over.

- [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d) - A function with the return type `App<...>` can return the result of `start` directly. Before, the compiler could say that a name was used more than once although it was not.

## 0.1.0-alpha.3

### Minor Changes

- [`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1) - Keep in a conversation only what a person got of an answer. Abort a run with a `CutError` that has this text, or call `memory.threads.cut` after the run.
- [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439) - Graphs, lists and tools can have thousands of parts. Each save now writes only what is new, and not all results so far, so the time and the size grow with the number of parts and no longer with its square. A graph of 4,000 nodes in a row takes 0.1 seconds instead of 7, and 4,000 parallel parts that save progress no longer run out of memory. Building long graphs and workflows is as fast.

  Progress that an earlier version saved still works. The other way around it does not: a process with an earlier version cannot go on with a run that this version has saved. It reports that the progress is incomplete and leaves the run alone, so update all workers that share a store.

- [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6) - `app.peek` says how one run is doing, without waiting for it and without reading all others. When a run goes on in another process, its `signal` now aborts with a `MovedError`, so a tool can tell that from being stopped.
- [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d) - Use the speech and transcription models of AI SDK providers. `speaker` turns text into sound, and `listener` turns a recording into text, also while the person still talks. The types, `Speaker` and `Listener`, are in `@lyen/core`, so you can also write your own.
- [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09) - `app.stop` also stops a queued run whose process crashed. Before, it rejected with a `NotFoundError`, and a run with tries left started again later. It now waits until no process can be working on the run, at most as long as the `lease` of its worker. A worker that takes the run over in the meantime stops it, and so does a process that is alive but cannot be reached, for example without `events`. Over A2A, such a task can now be canceled.

### Patch Changes

- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - An agent with an `output` stops with an error when the provider of its model filtered the answer. It asked again until its limit of steps before, and paid for each.
- [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad) - Load more than twice as fast. What cuts Chinese, Japanese and Thai texts into words is now made when it is first needed.
- [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8) - `retry` waits as long as the server of a model asks for in a `retry-after` header, if that is longer than `delay`, up to one minute. Until now all tries could be used up before a rate limit was over.
- [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d) - A function with the return type `App<...>` can return the result of `start` directly. Before, the compiler could say that a name was used more than once although it was not.

## 0.1.0-alpha.2

### Patch Changes

- Released from GitHub Actions for the first time. The code is the same as in the version before.

## 0.1.0-alpha.1

### Minor Changes

- [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459) - Several people can talk in one conversation: `app.say` takes an `author`, and the model learns who said what in a form that nobody can fake in a text. `app.answer` takes the `time` of a pause, which `app.listen` now tells, so that a late answer cannot count for a later question. `takeLease` gives one of several processes the sole right to work on something.

## 0.1.0-alpha.0

### Minor Changes

- [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756) - First release: tools, agents and workflows that declare the clients they need, and get them fully typed.

  - **Typed dependencies.** `createKit<Deps>()` gives you `tool`, `agent`, `skill`, `guard`, `workflow`, `graph`, `topic` and `start`. A tool lists what it `needs` and receives only that. `start` asks for exactly what everything you registered needs, however deeply it is nested, so a missing client is a compile error.
  - **Agents.** Structured output that can be shown while it is written, streaming, model fallback, and limits on steps and tokens. An agent is a tool, so a subagent is an agent in another agent's `tools`.
  - **Background tools.** Mark a tool, agent or workflow with `background`, and the agent goes on while it runs and reads the result when it is there. Calls survive a crash, can ask a person, and end with the run.
  - **Goals.** Give an agent a `goal`, and a model or a function of yours judges each answer. The agent goes on with what is missing, and the result says whether the goal was reached.
  - **Skills.** Instructions with tools, which an agent loads only when it needs them. Until then the model sees one line per skill, so prompts stay small.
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
  - **Keywords.** `Keywords` finds texts by the words, in any language and next to `Vectors`, with an in-memory `createKeywords`.
  - **Workflows.** Steps, parallel work, branches, loops, lists, waits, questions and early exits, with the data typed from one stage to the next. `graph` is the shape of a workflow as plain data. A workflow is a tool too.
  - **Graphs.** `graph` runs named tools, each as soon as the ones it waits for are done, with fan-out and conditions. Waiting for a node that does not exist, or reading a result you did not wait for, is a compile error.
  - **Per-run context.** List a dependency such as the signed-in user in `context`, and each run that needs it must pass it. Instructions, model choice, approval and every tool see the input, the dependencies and the run's id and path.
  - **People in the loop.** `ask` pauses a run until someone answers, and `approve` asks before a tool runs, always or depending on the input. `app.resume` continues the run, even in another process that shares the store, and `app.restart` goes back to an earlier step. Each save writes only what is new, however long the run is.
  - **Control over running work.** `app.nudge` sends a message to an agent while it works, `app.stop` ends a run and keeps its progress, and `app.continue` goes on after a stop, a failure, a limit or a crash without repeating what finished.
  - **Several processes.** With `events`, `app.stop` and `app.nudge` reach a run wherever it is active. `createStore`, `createCache` and `createEvents` live in memory, and any backend can take the place of these.
  - **Streams you can rejoin.** `app.follow` joins a run from any process, first with what has happened so far and then live, and stays through waits and new tries of a queued run.
  - **Background work, built in.** `app.queue` leaves a run to a worker, and `app.work` starts one, in any process that shares the store. `app.result` waits for what a queued run returns. It has delays, schedules that `app.crons` can change at any time, limits per tool, per customer and per minute that hold for all workers, retries with growing waits, sleeps that hold no process, and takes over from a process that is gone. No extra service is needed.
  - **Events.** `topic` defines a typed event and `app.send` sends it. `app.on` runs a tool for each one, and `wait` pauses a tool or workflow until the right one comes.
  - **Reliable runs.** Retries that repeat only what failed, timeouts, cancellation, and `step`, which never repeats finished work after a pause.
  - **Cached results.** Give a tool `cache: { ttl, key }` and it reuses results for a while. The `key` is required, so one user never sees what was fetched for another by accident.
  - **Cost.** `priced` gives a model your prices. The reply then says what a run cost, and `limit.cost` ends an agent that gets too expensive.
  - **Cached answers.** `cached` wraps any model, so that the same request gets the same answer without asking the provider again. `key` keeps the answers of customers apart.
  - **One clear start.** `start` takes `agents`, `workflows`, `tools`, `deps` and your own Pino logger as `log`, and every line carries the tool and the run. Names and ids are unique, and `name` and `description` tell people what a thing is.
  - **Watch results.** `app.watch` calls a function with each finished run, for example to score it or to count tokens.
  - **Old data goes when you say so.** `prune` removes runs that failed or were stopped, results, events and cache entries by age, and `memory.prune` conversations with the vectors, in small steps, from a schedule or by hand.
  - **Ready and healthy.** `app.ready` says whether the app can take work, and `app.health` checks the store, cache, events, the memory of every agent and your own connections.
  - **Easy to test.** Call `run` with fake clients, and script an agent's model with `mockModel`.
  - **Your choice of validator.** Works with Zod and ArkType, and depends on neither.
