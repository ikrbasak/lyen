# @lyen/core

Agents, workflows, graphs, skills and tools that declare the clients they need, and get them fully typed.

```sh
pnpm add @lyen/core zod pino
```

```ts
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

type Deps = { db: Pool };
const { tool, agent, start } = createKit<Deps>();

const user = tool({
  id: 'get-user',
  name: 'Find a user',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => find(deps.db, input.id),
});

const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Answers questions about users',
  model,
  instructions: 'Help the user.',
  tools: { user },
});

// Leaving out `db` is a compile error, because a tool of the agent needs it.
const app = start({ agents: { support }, deps: { db }, log: pino() });
const { text } = await app.run('support', 'Who is user 1?');
```

Get a `model` from [`@lyen/ai-sdk`](https://www.npmjs.com/package/@lyen/ai-sdk), which works with any AI SDK provider, or write one with the `Model` type.

## What you build with

| Function   | For                                                                                     |
| ---------- | --------------------------------------------------------------------------------------- |
| `tool`     | A function with a checked input and typed dependencies                                  |
| `agent`    | A model that calls tools, workflows and other agents until it has an answer             |
| `skill`    | Instructions with their own tools, which an agent loads when it needs them              |
| `guard`    | A rule that blocks or changes the text that goes in and out of an agent                 |
| `workflow` | Steps in one line: `step`, `map`, `parallel`, `branch`, `loop`, `each`, `sleep`, `ask`  |
| `graph`    | Named nodes that run as soon as what they wait for is done, with conditions and fan-out |
| `start`    | Turns them into an app, and asks for exactly what they need                             |

## Control a run

| Method                          | What it does                                        |
| ------------------------------- | --------------------------------------------------- |
| `app.run(name, input)`          | Runs it and returns the result                      |
| `app.stream(name, input)`       | The same, with text and events on the way           |
| `app.resume(name, id, answer)`  | Answers a run that waits for a person               |
| `app.nudge(id, message)`        | Sends a message to an agent while it works          |
| `app.stop(id)`                  | Stops a run and keeps its progress                  |
| `app.continue(name, id)`        | Goes on after a stop, a failure, a limit or a crash |
| `app.runs()` and `app.drop(id)` | Lists the saved runs, and forgets one               |

A tool pauses with `ask`, or before it starts with `approve`. The run then rejects with a `SuspendedError` that has its `id` and the `question`.

Progress is kept in memory unless you pass a `store`. A tool call that a crash cut off runs again, so wrap work that must not repeat in `step`.

## Work in the background

```ts
const id = await app.queue('report', { month: 5 }, { delay: 60_000 });

const worker = app.work({
  limit: 20,
  limits: { report: 2 },
  crons: [
    {
      id: 'daily',
      name: 'Daily report',
      description: 'Mails the numbers of the day before',
      run: 'report',
      input: { month: 5 },
      cron: '0 9 * * 1-5',
      zone: 'Europe/Paris',
    },
  ],
  failed: ({ id, error }) => alert(id, error),
});
process.once('SIGTERM', () => worker.stop({ wait: 10_000 }));
```

Workers can be in any number of processes that share a `store`, and need no other service. A run that sleeps or waits for a person holds no process. One whose process is gone goes on in another worker from its last saved progress, so a tool call may run twice: wrap work that must not repeat in `step`. A run that fails starts again up to 3 times.

`app.answer(id, value)` answers a queued run that waits for a person. The clocks of the processes must roughly agree.

## Services

Each has a version in memory, and any backend that fits the type can take its place.

| Option   | For                                                     | In memory        |
| -------- | ------------------------------------------------------- | ---------------- |
| `store`  | Paused runs, conversations and queued work              | `createStore()`  |
| `cache`  | Results of tools with a `cache`                         | `createCache()`  |
| `events` | `stop` and `nudge` for runs that are in other processes | `createEvents()` |
| `log`    | Your Pino logger, required                              |                  |

## Test without a provider

```ts
import { mockModel } from '@lyen/core';

const model = mockModel([[{ name: 'user', input: { id: '1' } }], 'It is Ada.']);
```
