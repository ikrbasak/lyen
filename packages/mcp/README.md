# @lyen/mcp

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Use the tools of [MCP](https://modelcontextprotocol.io) servers in Lyen, and offer your own app as one.

```sh
pnpm add @lyen/mcp
```

```ts
import { createKit } from '@lyen/core';
import { createClient } from '@lyen/mcp';
import type { Client } from '@lyen/mcp';

const { agent, start } = createKit<{ github: Client }>();

const helper = agent({
  id: 'helper',
  name: 'Helper',
  description: 'Works on issues',
  model,
  instructions: 'Help with issues.',
  needs: ['github'],
  extra: async ({ deps }) => ({
    tools: await deps.github.tools({ approve: ({ tool }) => tool.tool !== 'list_issues' }),
  }),
});

await using github = createClient({
  id: 'github',
  name: 'GitHub',
  description: 'Issues and code',
  server: { url: 'https://mcp.example.com', headers: { authorization: `Bearer ${token}` } },
  log,
});
const app = start({ agents: { helper }, deps: { github }, log });
```

A client is a dependency like any other: an app that lacks it does not compile, and a test passes a fake. It connects when it is first used.

## Tools

`client.tools` gives what the server offers now. Use it in `extra`, which runs for each run, or once in `tools`.

- `approve` is required, because a server can add tools at any time. Its function gets the tool, the input and the run.
- `only` takes some of the tools, by name or by a function.
- `optional: true` goes on without the tools when the server gives no answer. One server that is down then does not stop the run.
- Names begin with the `id` of the client, such as `github_list_issues`. Characters that models do not allow are replaced, and such a name ends with a short hash.
- A model sees the structured result if there is one, and the text otherwise. It also sees PNG, JPEG, GIF, WebP and PDF files, if its provider takes them: up to 10 for each result, with about 3.7 MB together. It gets a line about all others. The files are sent again with each step, so give an agent that gets many of them `compact`. Guards on results do not check files. `app.run` and the events of a stream have all of it.

If you know the input of a tool, make a tool of your own. The model then reads your description and your schema, which the server cannot change:

```ts
const report = tool({
  id: 'report-bug',
  name: 'Report a bug',
  description: 'Opens an issue in the repository',
  input: z.object({ title: z.string() }),
  needs: ['github'],
  run: async ({ input, deps, ...ctx }) =>
    deps.github.call('create_issue', { ...input, repo: 'lyen' }, { ...ctx, output: issue }),
});
```

`output` checks the structured result and gives it its type. Pass on `ctx`, so that the call can be cancelled, report progress and ask questions.

## One client for each customer

Pass a function that makes the client, and take the customer from `context`:

```ts
extra: async ({ deps }) => ({ tools: await deps.shops(deps.session).tools({ approve: true }) }),
```

Keep the clients in a map if customers come back often, by a key that no other customer can have. A remote connection closes after five minutes without a request, or after `idle`, and opens again when needed. A local program stays until `close`, unless you set `idle`.

## Questions of a server

A server can ask the user something in the middle of a call. The run pauses with a question of type `mcp`, also for days and across processes. Answer it like any other:

```ts
await app.resume('helper', id, { action: 'accept', content: { sure: true } });
```

The other actions are `decline` and `cancel`. This works with servers of the protocol version `2026-07-28`. Older ones ask while the call is open, which cannot be saved, so the questions are cancelled. A server can also refuse an answer that comes late.

## Sign in

`server.headers` is an object, or a function if a token changes. It goes only to the server itself. `server.auth` takes `{ token: async () => "..." }` or an `OAuthClientProvider` of [the MCP SDK](https://ts.sdk.modelcontextprotocol.io/v2/clients/oauth), which keeps the tokens where you want. When a person must sign in, the provider gets the address, and requests fail with the reason `unauthorized`. After the person came back, compare `state` and call `client.finish(query)`.

## When something fails

- `RemoteError`: the server answered with an error, for example because a tool failed. It is never retried.
- `ConnectionError`: there was no good answer. `reason` is `offline`, `timeout`, `unauthorized`, `invalid` or `closed`, and the details are in `cause`.
- The next request connects again. Lists are asked for a second time if an old connection turns out to be gone. A tool call is not, unless you set `retry` on a tool of your own, because the server may have done the work.
- A request ends after `timeout`, one minute by default, and a message can have at most `max` bytes, 10 MB by default.
- `client.check` fits `checks` of `start`.

## Trust

A server is a stranger, and all it sends is text that can try to mislead a model.

- Names, descriptions and results reach the model only as tools and results, never as instructions. They can still contain some. Use the `injection` guard and `approve`.
- `hints` such as `readonly` are what the server says about itself. Do not skip approval because of them, unless you trust it.
- A server can change what a tool does or says at any time. Name the tools you want in `only`, or wrap them as shown above.
- A question of a server can ask for secrets. Show people who asks, and the whole address before you open one.
- A local server is a program with your rights. It gets only a few environment variables, but it can read your files. Never take its command from a user.
- An address from a user can point into your own network, and OAuth goes to addresses that the server names. Pass a `fetch` that allows only some hosts.
- A schema from a server is checked in your process, and one made to be slow can hold it up.

Both ways to connect are supported, standard input and output and Streamable HTTP, with the protocol versions from `2024-10-07` to `2026-07-28`. The old transport with only server-sent events is not.

## Your app as a server

`createServer` offers chosen tools, agents and workflows of an app to MCP clients:

```ts
import { createServer } from '@lyen/mcp';

const server = createServer(app, {
  id: 'shop',
  name: 'Shop',
  description: 'Orders and refunds',
  tools: { order, support },
  hints: { order: { readonly: true } },
  resources: { order: { tool: order, uri: 'shop://orders/{id}' } },
  prompts: { reply },
  log,
});
```

Pass the same objects under the same names as to `start`. Nothing else of the app can be reached. A name that the app does not have does not compile, and neither does a request without the `context` that the offered tools need.

It starts no web server. Give `fetch` a web `Request` in your own, after your own sign-in:

```ts
hono.all('/mcp', async (c) => {
  const user = await signin(c.req.raw);
  return user
    ? server.fetch(c.req.raw, { context: { user }, caller: user.id })
    : c.text('Sign in first', 401);
});
```

In a program that clients start, use standard input and output instead. Nothing else may write to the output, so send the log to `stderr`, for example with `pino(pino.destination(2))`:

```ts
await server.stdio({ context: { user } });
```

- Clients get what a model would see of a result, so `show` also protects this way out. Pictures and files that it adds with `attach` arrive as such, but not from a resource or a prompt.
- An agent takes only a `prompt`. A client cannot choose a `thread` or a `user`, or send old messages. For an agent with memory, offer a tool of your own that takes the thread from `context`.
- A resource gives its tool the parts of the address as texts. The input of a prompt can also have only texts, and its tool returns the text. Neither can ask for approval.
- Clients learn what is wrong with the input. Every other error is only "The tool failed" and the id of the run, and the log has the rest. Return a text from `explain` to say more.
- Progress is a count without words, unless `progress` returns a text for an event.
- A run stops when the client cancels it or goes away.
- `fetch` keeps no sessions and works with many processes. Older clients are served too, but cannot be asked anything over HTTP.

### Runs that wait

By default a client learns that its run waits for approval, and its id. Someone on your side goes on with `app.resume`, and the result stays with you.

With `ask`, the caller is asked instead:

```ts
ask: {
  tools: ['support'],
  key: cfg.key,
  store,
  form: ({ question }) =>
    question === 'Which size?'
      ? { message: question, schema: z.object({ size: z.number() }), field: 'size' }
      : undefined,
},
```

- The caller approves its own call, and a program can say yes without showing it to anyone. List only tools for which that is enough.
- The question shows the name, description and input of the tool that waits, also of a tool inside an agent.
- `key` has at least 32 bytes and signs what the client sends back. An answer counts once, for the same tool, input and `caller`, and for ten minutes or `expires`. The client can read the id of the run in it.
- `store` is the one of your app. All processes must share it.
- If a process dies while it goes on with an answer, only you can go on with that run.

### What you must check yourself

- **Who asks.** `fetch` and `stdio` check nobody. Verify the token first, also that it was made for your server, and take `context` and `caller` from it, never from the request. The MCP SDK has `requireBearerAuth` for that.
- **The host.** A web page can point its own name at your machine, and then reach a server that only listens there. Set `hosts` to your host names, or check the `Host` header yourself.
- **Web pages.** Requests with an `Origin` are refused, unless it is in `origins`. CORS headers are up to you.
- **How much.** Limit the requests of each caller, and set a `limit` on agents. A body can have at most 4 MB.
- **Runs.** `app.resume`, `app.runs` and `app.drop` do not ask who calls them. Check that the run belongs to the person before you offer them.
