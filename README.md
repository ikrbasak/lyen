# Lyen

[![npm](https://img.shields.io/npm/v/@lyen/core)](https://www.npmjs.com/package/@lyen/core) [![npm alpha](https://img.shields.io/npm/v/@lyen/core/alpha)](https://www.npmjs.com/package/@lyen/core?activeTab=versions) [![release](https://github.com/ikrbasak/lyen/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/ikrbasak/lyen/actions/workflows/release.yml) [![license](https://img.shields.io/github/license/ikrbasak/lyen)](LICENSE) [![pkg.pr.new](https://pkg.pr.new/badge/ikrbasak/lyen)](https://pkg.pr.new/~/ikrbasak/lyen) [![maintained with changesets](https://img.shields.io/badge/maintained%20with-changesets-176de3)](https://github.com/changesets/changesets) [![built with Starlight](https://astro.badg.es/v2/built-with-starlight/tiny.svg)](https://starlight.astro.build)

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

A lightweight, TypeScript-first framework for AI tools with typed dependency injection. The name is a respelling of the French _lien_, meaning "link".

The [documentation](https://ikrbasak.github.io/lyen/) has guides, examples and the reference.

Tools declare the clients they need. The runtime passes them in, fully typed, with no factory wrappers.

```ts
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

type Deps = { db: Pool; redis: Redis };
const { tool, start } = createKit<Deps>();

export const user = tool({
  id: 'get-user',
  name: 'Find a user',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => find(deps.db, input.id),
});

const app = start({ tools: { user }, deps: { db }, log: pino() });
const data = await app.run('user', { id: '1' });
```

- `input` and `deps` are inferred. Using `deps.redis` above is a compile error, because it is not in `needs`.
- `start` asks for exactly what its tools need. A missing dependency is a compile error.
- Invalid input throws a `ValidationError` with the schema's issues, and the tool does not run.
- Models come from any AI SDK provider or gateway, through [`@lyen/ai-sdk`](packages/ai-sdk).
- Paused runs, queued work, memory and cache live in memory, in one file with [`@lyen/sqlite`](packages/sqlite), or in a database that many machines share with [`@lyen/postgres`](packages/postgres) or [`@lyen/redis`](packages/redis).
- [`@lyen/rag`](packages/rag) lets agents search your documents, and share what they learned.
- [`@lyen/files`](packages/files) turns HTML, PDF, Word, PowerPoint and Excel files into text to search.
- [`@lyen/sandbox`](packages/sandbox) lets agents run programs and work on files.
- [`@lyen/browser`](packages/browser) lets agents use web pages, only on the hosts that you allow.
- [`@lyen/chat`](packages/chat) lets agents talk to people on Slack, Microsoft Teams, Discord, Telegram and WhatsApp.
- [`@lyen/skills`](packages/skills) loads skills from `SKILL.md` files.
- [`@lyen/mcp`](packages/mcp) uses the tools of MCP servers, and offers an app as one.
- [`@lyen/a2a`](packages/a2a) uses agents of other frameworks over the A2A protocol, and offers your own to them.
- [`@lyen/acp`](packages/acp) lets people use an agent in the editor over the Agent Client Protocol.
- [`@lyen/voice`](packages/voice) lets people talk to agents and hear them.
- [`@lyen/otel`](packages/otel) sends traces to OpenTelemetry.
- [`@lyen/evals`](packages/evals) measures how good the answers are.
- [Zod](https://zod.dev) and [ArkType](https://arktype.io) are the supported validators.

Agents and workflows are tools too, so they nest freely, and the needs add up:

```ts
const { agent, workflow, graph } = createKit<Deps>();

const helper = agent({
  id: 'helper',
  name: 'Helper',
  description: 'Answers questions about users',
  model,
  instructions: 'Help the user.',
  tools: { user },
});
const flow = workflow({
  id: 'greet',
  name: 'Greet',
  description: 'Greets a user by name',
  input: z.object({ id: z.string() }),
})
  .step(user)
  .map(({ data }) => `Hello, ${data.name}`);
```

Memory works on any store. Pass a `thread` to continue a conversation, and a `user` to remember a person across conversations:

```ts
const memory = createMemory({ store, notes: true, compact: { model: small, tokens: 20_000 } });
const chat = agent({ ...rest, memory });
await app.run('chat', { prompt: 'Hi again', thread: 't1', user: 'ada' });
```

Guards check what goes in and out of an agent, before anyone sees it:

```ts
const support = agent({ ...rest, guards: [visible(), pii(), injection({ model: small })] });
```

When work does not follow one line, use a `graph`. Each node runs as soon as the ones it waits for are done, and sees only the results:

```ts
const report = graph({
  id: 'report',
  name: 'Report',
  description: 'Mails a user about the items',
  input: z.object({ id: z.string() }),
})
  .node('user', user, { with: ({ input }) => input })
  .each('items', item, { after: ['user'], with: ({ results }) => results.user.items })
  .node('mail', mail, {
    after: ['user', 'items'],
    when: ({ results }) => results.items.length > 0,
    with: ({ results }) => ({ to: results.user.mail, items: results.items }),
  });
```

`report.graph` is its shape as plain data, with `nodes` and `edges`, for a drawing of your own.

Dependencies that differ per run, such as the signed-in user, are typed as well. List them in `context` and pass them with each run:

```ts
const app = start({ tools: { orders }, deps: { db }, context: ['session'], log });
await app.run('orders', input, { context: { session } });
```

`start` takes each kind under its own key. Everything runs by name, and a name used twice is a compile error:

```ts
const app = start({
  agents: { helper },
  workflows: { flow, report },
  tools: { user },
  deps: { db, mail },
  log: pino(),
});
await app.run('helper', 'Who is user 1?');
```

- `log` is required and is your own [Pino](https://getpino.io) logger. Tools get it as `log`, with the tool and run on every line.
- Every tool, agent, workflow and skill has a unique `id` for logs and traces, a `name` for people, and a `description` for people and models.

Test a tool on its own, with fake dependencies:

```ts
await user.run({ input: { id: '1' }, deps: { db: fake } });
```

## Status

Early development. All packages are on npm with one shared version. The tests use local servers that speak the formats of model providers and chat platforms, and none of these has been tried for real yet. See [`examples`](examples) for programs that run, [`docs/scope.md`](docs/scope.md) for what Lyen does not do, and [`docs/adr`](docs/adr) for the reasons behind it.

## Development

You need [mise](https://mise.jdx.dev), which installs Node.js, pnpm and Lefthook.

```sh
mise install --locked
pnpm install
pnpm turbo run build typecheck test test:types lint format:check
```

[`AGENTS.md`](AGENTS.md) covers the layout, the rules and how to add a package.

[RELEASING.md](RELEASING.md) describes how a push to `alpha`, `beta` or `main` gets to npm.

## License

[MIT](LICENSE)
