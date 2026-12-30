# Lyen

A lightweight, TypeScript-first framework for AI tools with typed dependency injection. The name is a respelling of the French _lien_, meaning "link".

Tools declare the clients they need. The runtime passes them in, fully typed, with no factory wrappers.

```ts
import { createKit } from '@lyen/core';
import { z } from 'zod';

type Deps = { db: Pool; redis: Redis };
const { tool, start } = createKit<Deps>();

export const user = tool({
  id: 'get-user',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => find(deps.db, input.id),
});

const app = start({ tools: { user }, deps: { db } });
const data = await app.run('user', { id: '1' });
```

- `input` and `deps` are inferred. Using `deps.redis` above is a compile error, because it is not in `needs`.
- `start` asks for exactly what its tools need. A missing dependency is a compile error.
- Invalid input throws a `ValidationError` with the schema's issues, and the tool does not run.
- [Zod](https://zod.dev) and [ArkType](https://arktype.io) are the supported validators.

Agents and workflows are tools too, so they nest freely, and their needs add up:

```ts
const { agent, workflow, graph } = createKit<Deps>();

const helper = agent({ id: 'helper', model, instructions: 'Help the user.', tools: { user } });
const flow = workflow({ id: 'greet', input: z.object({ id: z.string() }) })
  .step(user)
  .map(({ data }) => `Hello, ${data.name}`);
```

When work does not follow one line, use a `graph`. Each node runs as soon as the ones it waits for are done, and sees only their results:

```ts
const report = graph({ id: 'report', input: z.object({ id: z.string() }) })
  .node('user', user, { with: ({ input }) => input })
  .each('items', item, { after: ['user'], with: ({ results }) => results.user.items })
  .node('mail', mail, {
    after: ['user', 'items'],
    when: ({ results }) => results.items.length > 0,
    with: ({ results }) => ({ to: results.user.mail, items: results.items }),
  });
```

`mermaid(report.graph)` draws it.

Dependencies that differ per run, such as the signed-in user, are typed as well. List them in `context` and pass them with each run:

```ts
const app = start({ tools: { orders }, deps: { db }, context: ['session'] });
await app.run('orders', input, { context: { session } });
```

Logging is off until you pass your own [Pino](https://getpino.io) logger. Tools get it as `log`, with the tool and run on every line:

```ts
const app = start({ tools: { user }, deps: { db }, log: pino() });
```

Test a tool on its own, with fake dependencies:

```ts
await user.run({ input: { id: '1' }, deps: { db: fake } });
```

## Status

Early development. Nothing is published to npm yet. See [`examples/basic`](examples/basic) for a program that runs.

## Development

You need [mise](https://mise.jdx.dev), which installs Node.js, pnpm and Lefthook.

```sh
mise install --locked
pnpm install
pnpm turbo run build typecheck test test:types lint format:check
```

[`AGENTS.md`](AGENTS.md) covers the layout, the rules and how to add a package.

## License

[MIT](LICENSE)
