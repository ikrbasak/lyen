# Declare dependencies in `needs`

A tool lists the clients it uses in `needs` and gets only those in `deps`. Agents, workflows and skills add up the needs of what they contain, and `start` asks for exactly that union. So a missing client is a compile error through any depth, a tool runs in a test with fake clients and without an app, and importing a tool opens no connection. The price is some of the hardest types in the code base, which have to stay fast: they are measured with large apps, and a type argument besides `createKit<Deps>()` counts as a design mistake.

## Considered options

- **Factories that close over a client,** such as `createUserTool(db)`. Plain JavaScript, but every tool needs a wrapper, and the wrappers of nested tools have to be passed along by hand.
- **A container with decorators or tokens.** It finds a missing dependency only when the program runs, and needs global state.
- **One context for each run that is checked when it starts,** as Mastra does with its request context. A mistake shows only when that tool runs. Lyen has `context` for what differs for each run, such as the signed-in user, but it is typed and listed in `needs` like everything else.
