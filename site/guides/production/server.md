---
title: In your server
description: Call the app from any server, and run workers next to it.
words: express, hono, next.js, nextjs, fastify, deploy, deployment, serverless, lambda, rest api, http, errors
---

Lyen has no server and no routes. An app is an object with methods, so call them from what you have.

```ts title="app.ts"
const desk = start({ agents: { chat }, deps: {}, store, log });
```

```ts title="server.ts"
// Your own sign-in goes here.
async function who({ headers }: Request): Promise<string | undefined> {
  const found = await db.user(headers.get('x-session') ?? '');
  return found?.id;
}

async function ask(request: Request): Promise<Response> {
  const person = await who(request);
  if (person === undefined) {
    return new Response(null, { status: 401 });
  }
  const { prompt } = z.object({ prompt: z.string().max(4000) }).parse(await request.json());
  const { text } = await desk.run(
    'chat',
    { prompt, user: person, thread: `web-${person}` },
    { signal: request.signal },
  );
  return Response.json({ text });
}
```

A function from `Request` to `Response` fits Hono, Next.js, Bun, Deno and others. For the server of Node, see the [example](/lyen/examples/chat-server/).

- **`signal`** stops the run when the person leaves. Leave it out if the run should go on.
- **Start the app once**, when the process starts, and not for each request.
- **Answer fast.** For work that takes longer than a request may, [queue](/lyen/workflows/queue/) it and return the id.

## An interface for all of it

An admin page or a studio finds what there is while it runs, so it has names only as texts. `app.named` takes such a name, and checks the input against the schema of what it finds:

```ts
// Only for people who may run everything. Check that before.
async function start(name: string, request: Request): Promise<Response> {
  const id = await app.named(name).queue(await request.json());
  return Response.json({ id });
}
```

| To show or do                                     | Call                                                                                         |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| What there is, and a form for its input           | `app.list()`, `app.about(name)`                                                              |
| Run, queue, answer or go back                     | `app.named(name)`                                                                            |
| Follow, stop or nudge a run                       | `app.named(name).follow(id)`, `app.stop(id)`, `app.nudge(id, text)`                          |
| What waits or works now                           | `app.runs({ status })`                                                                       |
| Past runs with their steps, and sums for charts   | `history.list()`, `get(id)`, `count()`, `totals()`: see [History](/lyen/production/history/) |
| Conversations, and what was noted about a person  | `memory.threads`, `memory.notes`                                                             |
| Schedules, when they came last, and one right now | `app.crons`; `history.list({ tags: { cron: id } })` has all of their runs                    |
| Scores and feedback of a run                      | `quality.get(run)`, `feedback.list({ run })`                                                 |
| Versions of skills                                | `library.list()`, `library.versions(name)`                                                   |
| Whether all is well                               | `app.health()`                                                                               |

## Errors

| Error             | What it means                                                        | A good status |
| ----------------- | -------------------------------------------------------------------- | ------------- |
| `ValidationError` | The input does not fit the schema                                    | 400           |
| `GuardError`      | A guard has refused the text                                         | 400           |
| `NotFoundError`   | There is no such run or conversation, or it belongs to somebody else | 404           |
| `BusyError`       | The run is still active                                              | 409           |
| `SuspendedError`  | The run waits for a person. This is no failure                       | 202           |
| `LimitError`      | The agent has reached its limit                                      | 422           |

Messages of other errors can have details of your system. Log them, and send something general.

## Workers

Run them in the same process for a small app, or in one of their own:

```ts title="worker.ts"
const worker = desk.work({ limit: 20 });
process.once('SIGTERM', () => {
  void worker.stop({ wait: 10_000 });
});
```

## Serverless

`app.run` works in a function, as long as the function may take the time. A worker needs a process that stays, so run it on a machine or in a container.
