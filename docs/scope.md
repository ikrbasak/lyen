# What Lyen does not do

Read this before proposing a feature. The reasons for larger decisions are in [`adr`](adr).

## Never

These are settled. A change needs a new reason, and not only a request.

| Not part of Lyen                                           | Instead                                                                                                                                |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A server or REST API                                       | Call the app from any server. See [ADR 0011](adr/0011-never-a-server.md)                                                               |
| Auth and user accounts                                     | The app knows who is asking, and passes it in `context`                                                                                |
| A studio, editor or dashboard                              | Traces go to any OpenTelemetry tool                                                                                                    |
| Deployers                                                  | It is a library, so it is deployed with the app                                                                                        |
| A logger of its own                                        | The user passes a Pino logger. See [ADR 0010](adr/0010-the-user-brings-the-logger.md)                                                  |
| Workflows made from data at runtime                        | Workflows are code, so the compiler checks them. Text, such as skills and instructions, can be changed at runtime with `createLibrary` |
| A list of model prices                                     | `priced`. See [ADR 0014](adr/0014-prices-come-from-the-user.md)                                                                        |
| Drawings of workflows                                      | `graph` gives plain data with `nodes` and `edges`                                                                                      |
| Running code of a model in `node:vm` or a worker thread    | `@lyen/sandbox`. See [ADR 0012](adr/0012-code-of-a-model-runs-in-a-container.md)                                                       |
| A limit on the depth or width of a graph                   | If a large one is slow, that is a bug                                                                                                  |
| A tested promise for other validators than Zod and ArkType | See [ADR 0005](adr/0005-support-zod-and-arktype.md)                                                                                    |

## Not now

These are not ruled out, but nobody works on them.

| Idea                                                           | Why not now                                                                                                                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrappers for the agent SDKs of vendors                         | They bring their own loop, so guards, approval and recovery would not hold. Agents that speak A2A can be connected through `@lyen/a2a`                                                             |
| PDF files and pictures from HTML or React                      | Useful, but it has little to do with agents. A tool can call any library for it                                                                                                                    |
| Code mode, where a model writes a program that calls its tools | A call in the middle of a program would have to wait for approval and survive a crash, and no good answer to that is known yet. `search` and calls at the same time already save most of the steps |
| Going back to a step of a run that has finished                | Only saved runs can go back with `app.restart`. The history has the finished ones, but not their progress                                                                                          |
| State that all steps of a workflow can change                  | The result of a step would depend on which one was faster. In a `graph`, each node reads the results of the earlier ones                                                                           |
| More databases                                                 | SQLite, Postgres and Redis cover most apps. The types in core are small enough to write another backend                                                                                            |
| Vectors and keywords in Redis                                  | They need modules that many Redis servers lack. SQLite, Postgres and memory have both                                                                                                              |
| An ACP client                                                  | It would start coding agents that can use the files of the machine                                                                                                                                 |
| Tests on Windows                                               | CI runs on Linux, and macOS is checked before each push                                                                                                                                            |

## Design decisions

Rules that shape the public API. `lyen-style` in `.claude/skills` has the rest.

- Inference first. An example that needs a cast is a reason to change the API.
- One idea instead of several: agents, workflows and graphs are tools, so a feature of tools works for all of them.
- Plain functions and objects. Only errors are classes.
- Everything has a unique `id` for machines, a `name` for people and a `description` for both.
- The safe way is the easy one. Whatever is less safe has to be turned on, and its name says so.
- A failure is never hidden. What the model can repair is a result for it, and everything else rejects the run or is logged.
- Ids that are saved are UUIDs of version 7, so they sort by time. Secrets and tokens are not, because a time can be guessed.
- No limit and no default that costs money without being visible in the docs.
