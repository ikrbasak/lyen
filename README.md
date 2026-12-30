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
- Any [Standard Schema](https://standardschema.dev) validator works, such as Zod or Valibot.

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
