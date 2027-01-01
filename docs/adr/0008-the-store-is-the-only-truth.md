# The store is the only truth, and events only wake

Runs, timers, queued messages and sent events are saved in the store, and a worker claims them with a lease. Pub/sub only wakes workers early and carries live text. So everything works with a store alone, a lost message costs a delay and never a run, and one small type with an atomic `add` is enough for memory, SQLite, Postgres and Redis to be a queue.

A lease can run out while its owner still works, so work can happen twice. Lyen does not promise "exactly once", because no queue can for calls to the outside. `step` keeps what has been done, and `call.id` is a stable key for systems that can ignore a repeated request.

## Considered options

- **Redis Streams as the queue.** Faster hand-over, but it ties durable runs to one server, and would be a second place that has to agree with the store.
- **A workflow engine such as Inngest.** It solves the same problem, but every user would have to run or rent it.
