---
'@lyen/core': minor
'@lyen/otel': minor
---

Label runs with `tags`, such as the plan of a customer or an experiment. `run`, `stream`, `queue` and `say` take them, tracers get them for every span, and `@lyen/otel` sends them as `lyen.tag.<name>`.
