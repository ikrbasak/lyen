---
title: Quickstart
description: From an empty folder to an agent that uses your code.
words: getting started, hello world, install, setup, first agent, tutorial, begin
---

You need Node 26 or newer and a key of a model provider. This page uses OpenAI, and [every other provider](/lyen/agents/models/) works the same way.

## Install

```sh
mkdir hello && cd hello
pnpm init
pnpm pkg set type=module
pnpm add @lyen/core @lyen/ai-sdk @ai-sdk/openai zod pino
pnpm add -D typescript @types/node
```

Zod checks the input of tools, and ArkType works too. Pino writes the log, which Lyen leaves to you.

```json title="tsconfig.json"
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "NodeNext",
    "types": ["node"],
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  }
}
```

`strict` matters: without it, the compiler misses a dependency that you forgot.

## Set the key

```sh title=".env"
OPENAI_API_KEY=your-key
```

Add `.env` to `.gitignore`. The package of OpenAI reads the key from the environment, so it never appears in your code.

## Write the agent

```ts title="main.ts"
import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

// 1. Everything that tools may use.
type Deps = { users: Map<string, { name: string; plan: string }> };
const { tool, agent, start } = createKit<Deps>();

// 2. A tool: a function that the model can call.
const user = tool({
  id: 'user',
  name: 'Find a user',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  needs: ['users'],
  run: async ({ input, deps }) => deps.users.get(input.id) ?? 'There is no such user',
});

// 3. An agent: a model with instructions and tools.
const helper = agent({
  id: 'helper',
  name: 'Helper',
  description: 'Answers questions about users',
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Answer in one sentence.',
  tools: { user },
});

// 4. The app, with the real clients.
const app = start({
  agents: { helper },
  deps: { users: new Map([['1', { name: 'Ada', plan: 'pro' }]]) },
  log: pino(),
});

const { text } = await app.run('helper', 'Which plan does user 1 have?');
console.log(text);
```

## Run it

```sh
npx tsc
node --env-file=.env main.ts
```

The model calls `user`, reads what it returns, and answers that Ada is on the pro plan.

## Take something away

Remove `users` from `deps` and run `npx tsc` again:

```txt
Property 'users' is missing in type '{}' but required in type 'Pick<Deps, "users">'.
```

The app knows what it needs because the tool said so. Nobody wrote that list.

## Next

- [Dependencies](/lyen/start/dependencies/): clients that differ for each request, such as the signed-in user.
- [Streaming](/lyen/agents/streaming/): show the answer while it is written.
- [Storage](/lyen/production/storage/): keep runs and conversations in a database. Until then they are in memory.
- [Examples](/lyen/examples/): whole programs to copy from.
