---
title: History
description: List and search past runs, see every step, and add up what they cost.
words: dashboard, observability, past runs, finished runs, analytics, cost, usage, audit, studio
---

{{core#See what has happened|loose}}

## A page of your own

```ts
import { createArchive, createHistory } from '@lyen/core';

const history = createHistory({ archive: createArchive(), log });

// `user` comes from your own session, never from the request.
async function past(user: string, last?: { id: string; began: number }) {
  return history.list({ user, first: 20, after: last });
}

async function details(user: string, id: string) {
  const run = await history.get(id);
  return run?.user === user ? run : undefined;
}
```

What an app can run is in `app.list()` and `app.about(name)`, and what waits for a person in `app.runs({ status: 'paused' })`: see [People](/lyen/agents/people/).
