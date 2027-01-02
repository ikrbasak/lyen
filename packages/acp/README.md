# @lyen/acp

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Use your agents in editors over the [Agent Client Protocol](https://agentclientprotocol.com), which Zed and others speak.

```sh
pnpm add @lyen/acp
```

The editor starts your program and talks to it over its input and output:

```ts
import { createServer } from '@lyen/acp';
import { pino } from 'pino';

const log = pino(pino.destination(2));
const memory = createMemory({ store });
const coder = agent({ ...rest, memory, tools: { read, edit } });
const app = start({ agents: { coder }, context: ['folder'], deps, store, log });

const server = createServer(app, 'coder', {
  id: 'coder',
  name: 'Coder',
  description: 'Works on the code',
  store,
  memory,
  log,
  context: ({ cwd }) => ({ folder: cwd }),
});

const worker = app.work();
await server.serve({ input: process.stdin, output: process.stdout });
await worker.stop();
```

- **Nothing else may write to the output.** Let your logger write to `stderr`, as above, and do not use `console.log`.
- **A worker** must run, in this program or another one with the same store and events.
- **A memory** is required, because it keeps what was said. Give the server the one of the agent.
- **`context`** gives the agent what it needs for a session, and only has to be there if it needs something. It is saved with each run, so keep secrets out of it.

In Zed, add the program to the settings:

```json
{
  "agent_servers": {
    "Coder": { "type": "custom", "command": "node", "args": ["/path/to/coder.js"] }
  }
}
```

## What people see

- The text and the reasoning of the agent as they come.
- Each tool that it calls, with the input and the result. Choose how with `look`, for example to show a change line by line:

```ts
look: ({ tool, input, data }) =>
  tool === 'edit' ? { title: 'Edit a file', kind: 'edit', content: [diff(input, data)] } : undefined,
```

- A question with "Allow once" and "Reject" for a tool with `approve`. Only a clear yes allows it. If the editor cannot ask, the answer is no. If the person dismisses the question, the turn ends.
- Any other question of a tool as a message. The next message is the answer, and `answer` turns the text into what the tool wants. Such a question survives a restart.
- That a request failed, but not why. The log has the rest. Return a text from `explain` to say more.

Sessions are kept in the store, so people can open old ones. Use a store that lasts, such as `@lyen/sqlite`.

## When the editor goes away

What the agent was working on is stopped, because nobody would see it. `serve` resolves once all of it has stopped. A request that was cut off by a crash is not finished either: it is stopped when the session is opened again. For the same reason, a request that fails does not start again by itself.

## Trust

- The editor can send anything that its person can. Files that were added to a message can contain text that tries to mislead the model. They are marked as files, but use the `injection` guard, and `approve` on tools that matter.
- `cwd` is only what the editor says. Your tools decide what they may touch, and `@lyen/sandbox` can hold them.
- MCP servers that the person has set up are passed to `context` as `servers`, and not used or checked. They are commands to run, and can contain secrets.
- Links are given to the model as text and not opened.
- One message can have at most 10 MB, or `max`. A longer one is skipped.
- If people connect from elsewhere, over your own transport, sign them in first and pass `user`. They never see the sessions of each other.

## What is supported

Version 1 of the protocol: sessions with list, load, resume and close, prompts with text, pictures, PDF and other files, updates, permissions and cancel. Modes, options, slash commands, plans, forms, and the files and terminals of the editor are not. Your tools use the disk themselves, so they do not see changes that were not saved yet.

Using other ACP agents from Lyen is not part of this package.
