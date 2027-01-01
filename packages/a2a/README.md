# @lyen/a2a

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

Use agents of other frameworks over [A2A](https://a2a-protocol.org), the Agent2Agent protocol, and offer your own to them.

```sh
pnpm add @lyen/a2a
```

## An agent of someone else as a tool

```ts
import { createClient } from '@lyen/a2a';

const travel = createClient({
  id: 'travel',
  name: 'Travel agent',
  description: 'Plans trips and books trains',
  url: 'https://travel.example',
  headers: { authorization: `Bearer ${token}` },
  log,
});

const helper = agent({ ...rest, tools: { travel: travel.tool({ approve: false }) } });
```

A model calls it with a `prompt`, and a workflow or an app can use it like any other tool. `approve` is required, because the text leaves your system.

- **Words as they come.** The events of the run have them as `data` of the type `Update`.
- **Questions.** If the agent asks something, the run pauses with a `Question`, also for days and across processes. Answer with a text, `true`, `false` or `{ text, data }`. If its `state` is `auth`, someone must first do something outside, such as sign in. Then `true` looks again, and `false` cancels.
- **Stopping.** When a run is stopped or takes longer than `timeout`, the task of the agent is canceled too. A run that is stopped while it waits for an answer does not do that.
- **Crashes.** The id of the task is saved with the run. A run that goes on in another process finds the task again and does not begin a second one. If the crash comes before the agent has said the id, the same message is sent again, and only agents that know it by its id, as Lyen does, take it once.

To choose what is sent, or to go on with a conversation, pass the client in `deps` and write a tool of your own. Pass on `ctx`, so that all of the above works:

```ts
const trip = tool({
  id: 'trip',
  name: 'Trip',
  description: 'Plans a trip to a city',
  input: z.object({ city: z.string() }),
  needs: ['travel'],
  show,
  run: async ({ input, deps, ...ctx }) => deps.travel.send(`A trip to ${input.city}`, ctx),
});
```

The result has the `text`, `data`, all `content`, and the `context` to pass to the next `send`.

### When something fails

- `RemoteError`: the agent refused, failed or canceled. `state` or `code` says which. It is never retried.
- `ConnectionError`: there was no good answer. `reason` is `offline`, `timeout`, `unauthorized` or `invalid`, and the details are in `cause`. A connection that breaks while the agent works is opened again, and it only fails after five failures in a row.
- A stream that says nothing for `timeout`, one minute by default, is checked with a second request. An answer or a stream can have at most `max` bytes, 10 MB by default.
- `client.check` fits `checks` of `start`.

### Trust

An agent is a stranger, and all it sends is text that can try to mislead a model.

- Your models read your `description`. What the card says is only in `client.card()`, for people.
- Its answers reach a model as results of a tool, never as instructions. They can still contain some. Use the `injection` guard, and `approve` on tools that matter.
- A question of it can ask for secrets. Show people who asks.
- `headers` only go to the host of `url`. A card that leads to another host is refused, unless the host is in `hosts`. Redirects are never followed.
- Links in an answer are not opened.
- An `url` from a user can point into your own network. Check it first.

## Your agent as a server

```ts
import { createServer } from '@lyen/a2a';

const server = createServer(app, 'support', {
  id: 'support',
  name: 'Support',
  description: 'Answers questions about orders',
  url: 'https://shop.example/a2a',
  store,
  log,
});

hono.get('/.well-known/agent-card.json', (c) => server.describe(c.req.raw));
hono.post('/a2a', async (c) => {
  const partner = await signin(c.req.raw);
  return partner ? server.fetch(c.req.raw, { caller: partner.id }) : c.text('Sign in first', 401);
});
```

It starts no web server and checks nobody. `describe` returns the card, the public description of the agent, and `fetch` answers a web `Request` after your own sign-in. A request without the `context` that the agent needs does not compile.

- Each message begins a task, which is a run of `app.queue`. The app needs a worker, `app.work()`, in the same process or another one.
- A task goes on when its caller goes away, and after a crash. `store` is the one of your app, and all processes share it.
- A message that comes twice begins one task.
- An agent with a memory remembers the conversation of the caller. Without one, each task begins anew.
- Callers can stream, read, list, follow and cancel their tasks. `keep` says for how long, 7 days by default. `server.prune({ age })` forgets old ones, so call it now and then.
- Callers see the text of the agent and nothing of its tools. A text from `progress` says more while it works.
- The caller only learns that a task failed, and the log has the rest. Return a text from `explain` to say why.
- The agent takes texts, data, pictures and PDF files. Change that with `files`. An address of a file is refused, because opening it would send a request out of your network.

### When a run waits

By default the caller learns that someone on your side must act, and the task has the state `AUTH_REQUIRED`. Its id is that of the run, so answer it with `app.answer(id, true)`. The task then goes on.

With `ask: true`, the caller is asked instead, and the task has the state `INPUT_REQUIRED`. The caller sees the name, description and input of the tool, and approves its own request. Another program can say yes without showing it to anyone, so only use this where that is enough. An approval needs a clear answer: "yes", "no" or the data `{ "approve": true }`. A function decides for each question:

```ts
ask: (question) => (question === 'Which size?' ? question : undefined),
```

### Notifications

With `push`, callers can name an address at which they are told when a task changes:

```ts
const server = createServer(app, 'support', { ...opts, push: { hosts: ['*.partner.example'] } });
const worker = server.work();
```

Without `hosts`, a stranger could send your server anywhere. Requests need HTTPS, follow no redirect and never go to a private network, unless the host is in `internal`. A notification that fails is tried 8 times, for some hours. It can come twice, and its caller sees the whole task each time.

### What you must check yourself

- **Who asks.** Take `caller` from your sign-in and never from the request. Callers with the same value share their tasks and conversations. `security` only writes into the card how to sign in.
- **How much.** Limit the requests of each caller, and set a `limit` on the agent. A body can have at most 4 MB, or `max`.
- **Secrets.** The store keeps `context`, and the tokens with which callers want to be told. Keep secrets out of `context`.
- **What it says.** All of a message comes from a stranger. Use the `injection` guard, and `approve` on tools that matter.

## What is supported

Version 1.0 of the protocol, over JSON-RPC and server-sent events. Version 0.3, gRPC, the REST binding, signed cards and a second card for callers who signed in are not. A client follows tasks itself and takes no notifications. Each server offers one agent, and a caller cannot send a message to a task that still works. Listing tasks reads all those of the caller.
