---
'@lyen/core': minor
'@lyen/sqlite': minor
'@lyen/postgres': minor
---

A history of all runs, also those that have ended: `createHistory({ archive: db.archive, log })`, given to `start` as `history`.

- `history.list`, `get`, `count` and `totals` find runs by name, status, user, conversation, labels and time, show every step of one, and add up calls, failures, times, tokens and cost.
- It is in tables of its own in the database that the app has, or in another one. Redis has none.
- What runs got and returned is only kept with `content`, which can also change each text first.
- Old runs go after 30 days, or after `keep`.
