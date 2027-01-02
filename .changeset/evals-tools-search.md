---
'@lyen/evals': minor
---

More scorers that need no model:

- `calls` also takes `never` and `max`, and without options it reads the `tools` of each case.
- `worked` says how many tool calls did not fail.
- `found` and `ranked` measure a search by the documents it should find.

`faithful` and `enough` also accept `sources` that the run returns, and not only those of the case.
