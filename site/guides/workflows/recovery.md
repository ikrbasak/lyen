---
title: Recovery
description: What is saved, what runs again after a crash, and how to write tools that survive it.
words: durable execution, crash, resume after restart, idempotent, checkpoint, replay, temporal, inngest, continue, step
---

Processes end: by a deploy, a crash or a machine that is gone. Lyen saves the progress of a run after each step, so another process can go on.

## What is saved

| Where      | When it is saved                                                |
| ---------- | --------------------------------------------------------------- |
| An agent   | After each answer of the model, and after each result of a tool |
| A workflow | After each stage                                                |
| A graph    | After each node                                                 |
| A tool     | After each `step`                                               |

What is saved does not run again. What was cut off in the middle does.

## Write tools that can run twice

A tool that was cut off starts again from the top. If it has sent a mail just before, it sends another one. So put each effect in a `step`:

```ts
const close = tool({
  id: 'close',
  name: 'Close an order',
  description: 'Pays an order back and tells the customer',
  input: z.object({ order: z.string(), to: z.string() }),
  needs: ['bank', 'mail'],
  run: async ({ input, deps, step }) => {
    await step(async () => deps.bank.refund(input.order, 20));
    await step(async () => deps.mail.send(input.to, 'Your money is on its way'));
    return 'Done';
  },
});
```

:::caution
Between the effect and its save there is a moment in which a crash makes it run again. Nobody can close that gap from outside. For money, pass a key that the other side knows, so that it does the work only once:

```ts loose
const key = await step(async () => crypto.randomUUID());
await bank.refund(key, 20);
```
:::

## Go on

**Queued runs go on by themselves.** A worker holds a run with a lease, which it renews. When it stops doing so, the next worker takes the run.

**Runs of `app.run` need you.** Look for them when the app starts:

```ts
for (const { id, name, status } of await app.runs()) {
  if (name === 'chat' && status === 'running') {
    await app.continue(name, id);
  }
}
```

If other processes of the app are alive, a run that is `running` can be theirs. Queue what must survive, and this question does not come up.

`app.continue` also goes on after an error, a stop or a limit.

## Stop in time

```ts
const worker = app.work();
process.once('SIGTERM', () => {
  void worker.stop({ wait: 10_000 });
});
```

The worker takes no new runs and gives the active ones 10 seconds. Those that are not done go on elsewhere.

## Change code while runs are paused

A paused run goes on with the code that is there when it goes on. So be careful with what it has already done:

- Steps of a tool are counted, so add new ones at the end.
- Keep the ids of stages and nodes that runs are waiting in.
- A tool that is gone answers the model that it is no longer available.

## See it

The example [Go on after a crash](/lyen/examples/recovery/) kills a worker in the middle of a run.
