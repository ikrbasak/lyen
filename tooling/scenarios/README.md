# @lyen/scenarios

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

Whole apps, tested from the outside. `src` is an app with memory, an approval, a workflow and an agent that calls another one. It keeps its data in SQLite and asks a server of `@lyen/providers` through a real package of the AI SDK. Each job runs in a process of its own, and some are killed while the provider has not answered yet.

The tests look at what the provider got and at what the tools did. After a crash, the new process must ask exactly what the old one had asked. This package is private. It is not part of `@lyen/providers`, because `@lyen/ai-sdk` uses that for its own tests and would then depend on itself.
