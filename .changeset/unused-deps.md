---
'@lyen/core': patch
---

A dependency behind a getter is now read only by runs that need it, also if they have a `context`. Before, each run with a `context` read all of them, which could open connections that nothing used.
