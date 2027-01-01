---
title: Queue and schedules
description: Leave runs to workers, limit them, and start them on a schedule, with only your database.
words: queue, cron, schedule, worker, background jobs, rate limit, concurrency, throttle, delay, app.queue, jobs
---

`app.run` works in the process that calls it. `app.queue` saves the run and returns at once, and a worker does it, in this process or in another one.

```ts
const jobs = start({ workflows: { report }, deps: {}, store, log });

const id = await jobs.queue('report', { month: 5 });

const worker = jobs.work({ limit: 20 });
const result = await jobs.result('report', id);
await worker.stop();
```

With a [store](/lyen/production/storage/) in a database, start the worker in a process of its own. It needs the same agents, workflows and clients as the app that queues.

## In detail

{{core#Work in the background|loose}}
