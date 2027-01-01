---
'@lyen/core': patch
---

A function with the return type `App<...>` can return the result of `start` directly. Before, the compiler could say that a name was used more than once although it was not.
