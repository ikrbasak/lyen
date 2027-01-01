---
'@lyen/evals': patch
---

`evaluate` compiles again when its cases have different values. Before, scorers such as `includes()` only fitted if there was a single case.
