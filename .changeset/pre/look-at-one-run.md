---
'@lyen/core': minor
---

`app.peek` says how one run is doing, without waiting for it and without reading all others. When a run goes on in another process, its `signal` now aborts with a `MovedError`, so a tool can tell that from being stopped.
