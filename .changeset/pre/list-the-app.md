---
'@lyen/core': minor
---

What an interface of your own needs to know about an app:

- `app.list()` names all agents, workflows, graphs and tools, and `app.about(name)` describes one of them: its input as JSON Schema, what it needs, what it is made of, and its graph.
- `app.runs()` takes a `name`, one or several `status`, and `first` and `after` to read some at a time.
