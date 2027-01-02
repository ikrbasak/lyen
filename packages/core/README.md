# @lyen/core

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Agents, workflows, graphs, skills and tools that declare the clients they need, and get them fully typed.

```sh
pnpm add @lyen/core zod pino
```

```ts
import { createKit } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';

type Deps = { db: Pool };
const { tool, agent, start } = createKit<Deps>();

const user = tool({
  id: 'get-user',
  name: 'Find a user',
  description: 'Finds a user by id',
  input: z.object({ id: z.string() }),
  needs: ['db'],
  run: async ({ input, deps }) => find(deps.db, input.id),
});

const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Answers questions about users',
  model,
  instructions: 'Help the user.',
  tools: { user },
});

// Leaving out `db` is a compile error, because a tool of the agent needs it.
const app = start({ agents: { support }, deps: { db }, log: pino() });
const { text } = await app.run('support', 'Who is user 1?');
```

Get a `model` from [`@lyen/ai-sdk`](https://www.npmjs.com/package/@lyen/ai-sdk), which works with any AI SDK provider, or write one with the `Model` type.

## What you build with

| Function   | For                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `tool`     | A function with a checked input and typed dependencies                                                 |
| `agent`    | A model that calls tools, workflows and other agents until it has an answer                            |
| `skill`    | Instructions with tools, which an agent loads when it needs them                                       |
| `guard`    | A rule that blocks or changes the text that goes in and out of an agent                                |
| `workflow` | Steps in one line: `step`, `map`, `parallel`, `branch`, `loop`, `each`, `sleep`, `wait`, `ask`, `exit` |
| `graph`    | Named nodes that run as soon as what they wait for is done, with conditions and fan-out.               |
| `start`    | Turns them into an app, and asks for exactly what they need                                            |

### Agents with very many tools

```ts
const office = agent({ ...rest, tools, search: { always: ['clock'], top: 5 } });
```

With `search`, the model sees the tools in `always` and one named `toolbox`, which finds the others by what they do. What it found can be called from the next step on, also after a pause and in later turns. The search looks at the words in the key, name and description of a tool; pass an `embedder` to search by meaning. Skills show the tools in them, so a search leaves those out. `plan.tools` can only narrow what is visible, so list `toolbox` there to keep the search.

### Pictures and files in results

A model gets what `show` returns, or else the whole result. `attach` adds files to it, so that the model can look at a photo, a chart or a scan:

```ts
import { attach } from '@lyen/core';

const chart = tool({
  ...rest,
  run: async ({ deps, input }) => deps.charts.draw(input), // { title, png }
  show: ({ title, png }) =>
    attach(`A chart of ${title}`, [{ type: 'file', media: 'image/png', data: png }]),
});
```

- `data` is base64 text, or an address. The app, a workflow and the events of a stream get what `run` returned.
- Which files a model can see depends on the model. `@lyen/ai-sdk` says what it does with the others.
- **Guards on results check the text and not the files**, nor the names. A hook sees them as `result.files`. If it returns something, that replaces the whole result, so return the files too if the model may see them.
- Files are saved with the messages: in the progress of the run, in the reply and in memory until the conversation is deleted. The model gets them again with each step, so keep them small. An agent with `compact` leaves out old ones and says so, and the model can see them again with `reread`. Each counts as about 1500 tokens there.
- The judge of a `goal` and summaries learn of files by the type only.
- Files of a tool in the background come in the message with its result.

### Tools that the provider runs

```ts
import { hosted } from '@lyen/ai-sdk';

const news = agent({ ...rest, model, hosted: { web: hosted(openai.tools.webSearch()) } });
const { text, sources, files } = await app.run('news', 'What is new in Node?');
```

Some providers search the web or run code themselves while the model answers. Lyen only passes such tools on, so they are not in `tools`: they have no `needs`, nobody approves them, and an app or a workflow cannot call them. The name is what the model sees, and `plan.tools` can leave them out.

- `sources` has each page or document once. `cited` marks those that the text refers to. `files` has what the model made, such as images.
- In a stream they are events: `source`, `file`, and `start`, `end` or `fail` with the provider in `by`.
- Calls and results stay in the messages, and go back only to the provider that ran them. A model of another provider, for example a fallback, neither sees these tools nor what they found, only the text.
- A guard on results sees what they found, but the model has already read it. So a guard that blocks it ends the run, and what a guard changed does not go back to the provider. Some providers encrypt what they found, and then a guard sees little more than titles and addresses. A guard on the output sees the titles and addresses of sources, and a source that it would change is left out. No guard sees files.
- Files and results are kept whole: in the messages, in saved progress, in the result of a queued run, where a file is both in `files` and in `messages`, and in memory until the conversation is deleted. An image can be several megabytes, so choose a store that can hold it. A summary by `compact` has no files.
- `priced` counts tokens only, not what a provider charges for each search.
- What an agent finds stays with it. An agent that calls it gets only its answer.

### Tools and skills for one run

```ts
const support = agent({
  ...rest,
  tools: { order },
  needs: ['shops'],
  extra: async ({ input, deps }) => ({ tools: await deps.shops.tools(input.user) }),
});
```

`extra` adds `tools` and `skills` to those the agent always has, for example what a customer has turned on. What they need must be in the agent's own `needs`; anything else is a compile error, so `start` still asks for all of it. They work with `search`, `plan` and `background` like any other tool.

- `extra` runs once when a run begins, and again when the run goes on after a pause or a crash. If a tool that the model called is gone by then, the model reads that it is no longer available.
- Put a choice that must stay the same for the whole run in `step`, such as `await step(() => pickVersion())`. Going on then returns the first choice.
- If `extra` rejects, so does the run. Catch what the agent can do without, such as a server that is down.
- Two things with the same name or `id` make the run reject. Tools that differ between customers need different ids, because an `id` is also the key of a tool's `cache`.

### Skills that change without a release

```ts
const library = createLibrary({
  id: 'support',
  name: 'Support',
  description: 'What the support agent knows',
  store,
  tools: { refund },
  log,
});
const support = agent({
  ...rest,
  needs: ['shop'],
  extra: async (ctx) => ({ skills: await library.skills(ctx, { by: ctx.input.user }) }),
});

const text = { description: 'How to refund an order', instructions, tools: ['refund'] };
const version = await library.save('refunds', text, 'Asks for the order first');
await library.activate('refunds', 1, { trial: { version, share: 0.1 } });
```

A library keeps skills in a `store`, with every version of them. A stored skill is text and names of tools that you registered in code, never code.

| Method                             | What it does                                                               |
| ---------------------------------- | -------------------------------------------------------------------------- |
| `library.save(name, text, note)`   | Adds a version, which nobody gets yet. Rejects if it names an unknown tool |
| `library.activate(name, version)`  | Gives it to new runs. Activate an older one to go back                     |
| `library.deactivate(name)`         | Takes the skill out of use, and keeps its versions                         |
| `library.versions(name)`, `read`   | Lists the versions, and reads one                                          |
| `library.list()`                   | Lists all skills, with the active version and the trial of each            |
| `library.skills(ctx, { by, pin })` | Reads the skills for one run. `pin: { refunds: 2 }` fixes a version        |
| `library.text(ctx, name)`          | Reads only the instructions, for the `instructions` of an agent            |

A `trial` gives a share of the runs another version. `by` decides who is in it, for example a user, and every process decides the same. Without `by`, it is the run. A run that has begun keeps its versions, also after a crash. The store is read once when a run begins, not for each step.

If a tool was removed from the code, stored skills that name it lose it, and that is logged. **Whoever can write to the store controls what the agent is told**, so check who may call `save` and `activate`.

To keep the instructions of agents the same way, use a separate library for them:

```ts
instructions: async (ctx) => (await prompts.text(ctx, 'support')) ?? 'Help the customer.',
```

### Guards

```ts
const support = agent({
  ...rest,
  guards: [
    pii({ live: true }),
    judge({
      id: 'polite',
      name: 'Polite',
      rule: 'Insults',
      model: small,
      on: ['output'],
      retry: { max: 2 },
    }),
  ],
});
```

A guard looks at what people send (`input`), what the agent writes (`output`) or what its tools return (`result`). It lets a text pass, changes it, or refuses it. These are built in, and `guard` makes your own:

| Guard                        | What it does                                                             | Asks a model |
| ---------------------------- | ------------------------------------------------------------------------ | ------------ |
| `pii()`                      | Hides mail addresses, phone numbers, cards, IBANs, IP addresses and keys |              |
| `personal({ model })`        | Hides names and street addresses, or what you list in `find`             | yes          |
| `injection({ model })`       | Blocks attempts to take over the agent                                   | yes          |
| `moderation({ model })`      | Blocks harmful content                                                   | yes          |
| `language({ allow, model })` | Blocks other languages than those in `allow`                             | yes          |
| `judge({ rule, model })`     | Blocks what matches a rule in plain words                                | yes          |
| `confidential(text)`         | Blocks quotes of a text, such as the instructions. Misses translations   |              |
| `length(max)`                | Blocks texts that are too long                                           |              |
| `visible()`                  | Removes characters that people cannot see                                |              |

**Order.** A guard that can change a text runs before those after it in the list, and they get the changed text. One with `changes: false` can only refuse, so those after it run at the same time. All that ask a model are of this kind, except `personal`. If several refuse, the first in the list decides the error, whichever was faster. A guard that answers without waiting, such as `length`, keeps the ones after it from starting, so put it first.

**Another try.** A guard on the output can return `{ retry: 'reason' }`. The refused answer is dropped, and its tool calls do not run. The model reads the reason and writes again, at most `retry.max` times in a run, twice by default. After that, the guard blocks. The refused answer counts in `usage` and as a step. In `messages`, the reason has `from: 'guard'`.

**Live text.** With a guard on the output, an answer is shown only once all of it was checked. With `live`, it is checked and shown in pieces, if every guard on the output has it:

| `live`             | A piece ends                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| `{ size: 200 }`    | After a sentence, once there are 200 characters                                                  |
| `(text) => number` | Where your function says. It gets what was not checked yet, and returns how much is ready        |
| `true` for `pii`   | At a word that no match can go across, so nothing is missed that a check of the whole would find |

What a guard refuses is never shown. But what came before it has been, and cannot be taken back: a stream then ends with an error, or begins a new `message` for another try. A guard on live text knows what came `before`, but not what comes next. So leave `live` out if a text can only be judged as a whole. Each piece is one more call for a guard that asks a model. Text also waits for the end if the agent has `hosted` tools and a guard on results.

**What an agent is about to write.** Use a hook for the input of tool calls. It knows the tool and the type of its input, and can use a guard too:

```ts
const safe = injection({ model: small });

const scribe = agent({
  ...rest,
  tools: { add },
  hooks: {
    before: async (at) => {
      const { call, is } = at;
      const text = is(add, call) ? `${call.input.title}\n${call.input.text}` : '';
      const res = await safe.check({ ...at, deps: {}, on: 'input', before: '', text });
      return res && 'block' in res ? res : undefined; // The model reads the reason.
    },
  },
});
```

### Hooks around tool calls

```ts
const support = agent({
  ...rest,
  tools: { refund },
  needs: ['audit'],
  hooks: {
    before: ({ call, is }) =>
      is(refund, call) && call.input.amount > 100 ? { block: 'Ask a person' } : undefined,
    after: async ({ call, result, deps }) => {
      await deps.audit.add(call, result);
    },
  },
});
```

Hooks run around each tool call of an agent, also when it calls another agent or a workflow. `before` can return another `input`, or a reason to `block` the call, which the model reads. `after` can return other `data` and `files` for the model. `is` tells which tool it is, and gives `call.input` its type.

1. The input of the model is validated. If it is invalid, `before` does not run.
2. `before` runs, and an input that it returns is validated too. A person who must approve the call sees that input.
3. Approval, the cache, and the tool with all its tries follow. `before` runs once for all tries.
4. `after` runs, also for a call that failed, was blocked or was declined. Guards for results come last.

For a `background` tool, both run around the real work, not around the note that it has started. A finished hook does not run again when a paused run goes on. A crash right after a hook, before it was saved, makes it run again, so use `call.id` as a key when you write to another system. If a hook throws, the model reads the error, and a call that `before` was checking does not run.

## Control a run

| Method                            | What it does                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `app.run(name, input)`            | Runs it and returns the result                                                                                               |
| `app.stream(name, input)`         | The same, with text and events on the way                                                                                    |
| `app.resume(name, id, answer)`    | Answers a run that waits for a person                                                                                        |
| `app.nudge(id, message)`          | Sends a message to an agent while it works                                                                                   |
| `app.stop(id)`                    | Stops a run and keeps its progress                                                                                           |
| `app.continue(name, id)`          | Goes on after a stop, a failure, a limit or a crash                                                                          |
| `app.restart(name, id, { from })` | Goes back to a step of a workflow or graph, and does it and all that follows again                                           |
| `app.watch(name, hear)`           | Calls `hear` with each finished run of this process, for example to score it                                                 |
| `app.runs({ status, first })`     | Lists the saved runs, by name and status, some at a time                                                                     |
| `app.drop(id)`                    | Forgets a saved run                                                                                                          |
| `app.list()`                      | Lists the agents, workflows, graphs and tools of the app                                                                     |
| `app.about(name)`                 | Describes one of them: its input as JSON Schema, its parts and its graph, and the model, instructions and limits of an agent |
| `app.named(name)`                 | Finds one by a name from outside, and runs, queues, answers or follows it with any input, which is checked                   |

`list`, `about` and `runs` return plain data, so an interface of your own can be built on them: a form from `input`, a drawing from `graph`, and a list of what waits.

A tool pauses with `ask`, or before it starts with `approve`. The run then rejects with a `SuspendedError` that has its `id` and the `question`.

`app.restart` works on runs that failed, were stopped or are paused, since a finished run is not kept. `flow.steps` lists the names: the id of a tool, the name of a node, or the method, such as `map`. A name that comes again gets a number, such as `mail 2`.

Progress is kept in memory unless you pass a `store`. A tool call that a crash cut off runs again, so wrap work that must not repeat in `step`.

### Check who asks

Lyen does not know your users. `resume`, `answer`, `stop`, `nudge` and `follow` act for anyone who has the id of a run, and so do `continue`, `restart`, `result`, `peek` and `drop`. `app.runs()` lists the runs of everyone. An id is not a secret: those that Lyen makes are UUIDs of version 7, which show when they were made. So your API must check that a run belongs to the caller before it calls them. Choose the id yourself, and save its owner before the run starts:

```ts
// `user` comes from your own session, never from the request.
async function ask(user: string, prompt: string) {
  const id = crypto.randomUUID();
  await db.owners.insert({ id, user });
  return app.stream('chat', prompt, { id });
}

async function check(user: string, id: string) {
  const row = await db.owners.find(id);
  if (row?.user !== user) throw new Error('Not found');
}

async function stop(user: string, id: string) {
  await check(user, id);
  await app.stop(id);
}
```

`app.say` and `app.listen` do check. They reject with a `NotFoundError` if the conversation belongs to another `user`, or if it has one and you pass none. But they believe the `user` and the `context` that you pass, so take both from your session. A conversation without a `user` is open to everyone who knows its `thread`. The `run` that they give you comes from a checked conversation, but `app.answer` and `app.stop` do not check that an id they get is one of those. The `error` of a run that ended is meant for you, so do not show it to people.

## Go on while a slow tool runs

```ts
const build = tool({
  ...rest,
  id: 'build',
  background: true,
  run: async ({ deps }) => deps.ci.build(),
});
```

The model learns at once that a `background` tool has started, and goes on. The result comes in a later message, as an error if the tool failed. An agent that has nothing left to do waits for its tools, so no result is lost. Agents and workflows can have `background` too.

- After a crash or a stop, a call that had not finished goes on from its last `step`, and one that had finished does not run again.
- When a call asks a person or sleeps, the run pauses only once nothing else can go on. Each answer reaches the call that asked.
- A stop, a limit or an error of the agent aborts the calls, and the run ends once they have. Listen to `signal` in tools that take long.
- In a stream, `end` comes when the tool is really done, with the same `call` as `start`.

Results are messages with the role `user`, since models take only one result for each call. They have `from: 'task'`, so that you can leave them out when you show a conversation.

## Work until a goal is reached

Give an agent a `goal`, and a judge decides whether each answer reaches it. If not, the agent reads what is missing and goes on.

```ts
const coder = agent({
  ...rest,
  needs: ['repo'],
  goal: {
    text: 'All tests pass',
    judge: async ({ deps }) => {
      const { ok, output } = await deps.repo.test();
      return ok ? { reached: true } : { reached: false, missing: output };
    },
    tries: 5,
  },
});

const { data, goal } = await app.run('coder', 'Fix the bug');
if (goal?.reached === false) console.warn(goal.missing);
```

`judge` can also be a model, which sees the conversation and what the tools returned. Its tokens count towards `usage` and `limit`. When the tries run out, the run ends with the last answer, and `goal` says what is missing. An agent that calls this one sees that too. An answer is judged only once it fits the `output` schema and has passed the guards. If the judge gives no clear verdict, the run fails, and `app.continue` asks it again. Memory keeps only the last answer, not the refused ones. A stream shows all of them, each as a `message` of its own.

## Remember conversations

Give an agent a `memory`, and pass `thread` and `user` with a prompt.

```ts
const memory = createMemory({ store, notes: true, name: model });
const chat = agent({ ...rest, memory });

await app.run('chat', { prompt: 'Where should I go in May?', thread: 't1', user: 'ada' });
```

`notes` keeps facts about a user, `recall` finds earlier turns by meaning, and `compact` sums up long conversations. `name` lets a model name new conversations. Without it, the name is the start of the first message.

| Method                               | What it does                                                                             |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `memory.threads.list({ user })`      | Lists the conversations of a user, the last used first. `after` goes on                  |
| `memory.threads.get(id)`             | Reads the name, the times and your own `data`                                            |
| `memory.threads.set(id, change)`     | Changes the name or `data`                                                               |
| `memory.threads.turns(id)`           | Reads every turn, word for word, with the id of its run                                  |
| `memory.threads.copy(id, { until })` | Branches a conversation, after the run `until` or at its end                             |
| `memory.threads.cut(id, turn)`       | Takes out of an answer what the person did not get                                       |
| `memory.threads.all()`               | Lists the conversations of everyone, for those who may see them                          |
| `memory.notes.get({ user })`         | Reads what an agent has noted about a person. `set` corrects it, and `delete` removes it |
| `memory.delete({ thread })`          | Forgets a conversation. With `user`, also everything else of this user, with the notes   |

A run that names the thread of another user rejects with a `NotFoundError`. `memory.threads` does not know who asks, so check the `user` of a thread before you show or change it.

A run that is stopped leaves nothing in the conversation. If the person did get a part of the answer, for example because a voice read it out, abort with that part: `stop.abort(new CutError(text))`. The agent then keeps the question, what its tools have done, and `text`. [`@lyen/voice`](../voice) does this for you.

## Talk to a conversation

`app.run` answers one prompt. In a chat, people write again while the agent still works, close the page, or write from two devices. `app.say` sends a message to the conversation, whatever its runs do, and `app.listen` follows it over all of its runs:

```ts
app.work(); // in at least one process

const talk = { thread: 't1', user: 'ada' };
await app.say('chat', { ...talk, prompt: 'Where should I go in May?' }, { id: 'msg-1' });

for await (const heard of app.listen('chat', talk, { signal })) {
  if (heard.type === 'message') show(heard.message); // by a person, the agent or a tool
  if (heard.type === 'text') write(heard.text); // a piece of a new answer
  if (heard.type === 'paused') ask(heard.run, heard.question);
  if (heard.type === 'ended') done(heard.run, heard.error);
}
```

The agent needs a `memory`, and at least one worker must run. There is never more than one run of `say` at a time in a conversation, also with several processes and after a crash. Messages are read in the order they were sent, and none is lost or handled twice. Pass the `id` that the message has at its source, and sending it again changes nothing.

`busy` says what a message does while a run is active:

| `busy`            | What happens                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `'join'`, default | The run reads it at its next step. If it ends before, the next run does                                                 |
| `'wait'`          | It gets a run of its own, after the active one                                                                          |
| `'stop'`          | It interrupts the model and the tools, and the same run goes on with the message. An interrupted call is not done again |

- Messages that wait are read together. With `delay`, a new run waits so many milliseconds for more of them.
- A run only reads messages of the same agent, `user` and `context`. Others get a separate run.
- In a group, pass the `author` of a message: `{ id, name }`. `user` is then what the people share, such as the channel. The model reads such a message as JSON, `{"from":{"id":"U1","name":"Ada"},"text":"Hi"}`, so nobody can write a text that looks like one of someone else. Names can be chosen freely, so decide by the `id`.
- A message is never the answer to a question. If the run waits for a person, `say` returns the `question`, and `app.answer(run, value)` answers it. Pass the `time` of the pause as well, and a late click cannot answer a question that came after it. With `busy: 'stop'` the question is dropped, unless it is whether the agent may start at all.
- `listen` begins with the last 20 turns, or as many as `last` says, and with what the active run has done. After a crash or a lost connection, part of an answer can come again as a whole message.
- Without `events`, an interruption can take a second, and listeners in other processes get whole messages only.

`app.run` and `app.queue` do not know about this. Do not use them on a conversation that also gets messages with `say`, or two runs can answer at once.

## Keep long runs and conversations small

```ts
const coder = agent({ ...rest, compact: { tokens: 100_000, model: small } });
```

Once the messages have about `tokens` tokens, `compact` replaces old, long results of tools, and the files, by short notes in what the model gets. What is saved, and what a reply and `memory` hold, stays whole. The model can read a result again, in parts, with a tool named `reread`.

- The last three messages with results, errors, loaded skills and short results stay as they are. So do results of `hosted` tools, because the provider needs them back unchanged.
- It shrinks to about half of `tokens` at once, and then leaves the messages alone until they are too long again. So the provider can reuse its cache for all steps in between, and the same messages always give the same request, also after a pause or a crash.
- Tokens are estimated from the length of the text, about four letters for each. Instructions and the list of tools do not count, so leave room for them, and more for languages such as Chinese.
- The judge of a `goal` reads the shortened messages too. If `plan` returns `messages`, those are sent as they are, and if it returns `tools`, add `reread` to keep that tool.

With a `model`, older messages of the run are summed up as well. This begins in the background at three quarters of `tokens`, so the agent does not wait, and results are only shortened if the summary comes too late.

- The last quarter or so stays word for word, and so does everything that people wrote and each loaded skill. A call is never parted from its result, so a summary ends before a call in the background that is still running.
- The summary is saved with the run, next to the messages it stands for, and survives a crash. One that was cut off is begun again. One that fails is logged, and the next try comes ten messages later.
- Its tokens and cost count for `usage` and `limit`. Only one that is stopped because the agent is done or paused is not counted, because a provider tells the usage at the end.
- It covers one run. For the runs before it, use `compact` of `createMemory`, which begins at about 60 % of its `tokens` after an answer was given, and makes an answer wait only once a conversation is beyond `tokens`. That summary is not in the `usage` of any run, because the run is over by then. Traces and metrics do count it.

A model can also say that it is full. An agent with `compact` then shortens the messages and asks again, up to three times, and keeps to the smaller size for the rest of the run. In that case only the last message with results is sure to stay whole. If that does not help, a `compact.model` sums up at once. If that is not enough, the next model of the list is asked, and after the last one the run rejects with a `ContextError`. Set `compact: true` to shorten only then. That needs no number, but costs a rejected request each time, once for each run. A model of your own takes part if it throws a `ContextError` itself; `@lyen/ai-sdk` does that for all its providers.

## Work in the background

```ts
const id = await app.queue('report', { month: 5 }, { delay: 60_000 });

const worker = app.work({
  limit: 20,
  limits: {
    report: 2,
    mail: { total: 5, rate: { max: 100, per: 60_000 }, key: ({ input }) => input.customer },
  },
  crons: [
    {
      id: 'daily',
      name: 'Daily report',
      description: 'Mails the numbers of the day before',
      run: 'report',
      input: { month: 5 },
      cron: '0 9 * * 1-5',
      zone: 'Europe/Paris',
    },
  ],
  failed: ({ id, error }) => alert(id, error),
});
process.once('SIGTERM', () => worker.stop({ wait: 10_000 }));
```

Workers can be in any number of processes that share a `store`, and need no other service. A run that sleeps or waits for a person holds no process. One whose process is gone goes on in another worker from its last saved progress, so a tool call may run twice: wrap work that must not repeat in `step`. A run that fails starts again up to 3 times.

A number in `limits` holds for one worker. `total` and `rate` hold for all workers together, so give each of them the same limits, and `key` applies both to each customer by itself. A run that must wait does not hold up the others, and does not use up a try.

`app.result('report', id)` waits for a queued run in any process, and returns what it returned. Results are kept for an hour, or for the `keep` milliseconds you pass to `queue`. `app.peek('report', id)` says how the run is doing now, without waiting.

The `signal` of a run aborts when it is stopped, but also when it goes on in another process, for example because its worker was stopped. Then `signal.reason` is a `MovedError`. Do not cancel work outside in that case.

`app.stop(id)` also works when the process of a queued run is gone: the run does not start again. It waits until no process can be working on the run any more, which takes as long as the `lease` at most. So it does for a process that is alive but cannot be reached, for example without `events`.

`app.follow('chat', id)` joins a run that is active anywhere, for example after a page was reloaded. It starts with what has happened so far and goes on live. Other processes need `events` for it.

`app.answer(id, value)` answers a queued run that waits for a person. None of the three [checks who asks](#check-who-asks). The clocks of the processes must roughly agree.

Schedules that change while the app runs, such as one for each user, are kept in the `store`, and any worker fires them:

```ts
await app.crons.set({
  id: 'digest-7',
  name: 'Digest',
  description: 'Mails what is new',
  run: 'digest',
  input: { user: '7' },
  cron: '0 8 * * *',
  zone: 'Europe/Paris',
});
await app.crons.pause('digest-7');
await app.crons.run('digest-7'); // now, and resolves to the id of the run
await app.crons.get('digest-7'); // { paused: true, next, last: { time, run }, ... }
```

There are also `resume`, `delete` and `list`. Times that a paused schedule missed do not come back.

## Remove old data

Nothing is removed by itself, except results and cache entries whose time is over. `prune` removes what you name, by hand or on a schedule:

```ts
const day = 86_400_000;

const clean = tool({
  id: 'clean',
  name: 'Clean up',
  description: 'Removes old data',
  input: z.object({}),
  needs: ['store', 'cache', 'memory'],
  run: async ({ deps: { store, cache, memory }, signal }) => {
    await memory.prune({ age: 365 * day, signal });
    return prune({
      store,
      runs: { age: 30 * day },
      results: { age: day },
      events: { age: 7 * day },
      cache,
      signal,
    });
  },
});

app.work({ crons: [{ ...about, run: 'clean', input: {}, cron: '0 3 * * *' }] });
```

| What              | Which                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `runs`            | Those that failed or were stopped, and have not changed for `age` milliseconds. Paused and running ones only if `status` names them |
| `results`         | Results of queued runs that ended so long ago, and all whose `keep` is over                                                         |
| `events`          | Events that no worker could handle for so long, and the ids of messages that `app.say` handled so long ago                          |
| `cache`           | Values whose time to live is over. Redis does this by itself                                                                        |
| `memory.prune`    | Conversations that nobody has used for so long, with the notes and vectors. Notes about a user stay                                 |
| `knowledge.prune` | Old versions in a knowledge base of `@lyen/rag`                                                                                     |

It reads and removes a few entries at a time, `batch`, so it does not lock a database for long. Several processes can do it at once, and it can be cut off and run again. It reads all saved runs to find the old ones.

A run that a worker has is never removed. A run that was started with `app.run` and is `running` may be active in another process or have been cut off, and nothing tells them apart. So if you name `running`, choose an age that no run reaches.

## React to events

```ts
const paid = topic({
  id: 'order-paid',
  name: 'Order paid',
  description: 'A customer paid an order',
  data: z.object({ order: z.string(), total: z.number() }),
});

app.on(paid, {
  id: 'receipt',
  name: 'Receipt',
  description: 'Mails a receipt for every order',
  run: 'mail',
  input: ({ order }) => ({ order }),
});
await app.send(paid, { order: '7', total: 20 });
```

A tool can also wait for an event, and so can a workflow with `.wait`. It gets `undefined` when the time is over:

```ts
run: async ({ input, wait }) => wait(paid, { match: { order: input.id }, timeout: 86_400_000 }),
```

A worker hands out events, so at least one must run. Add the same triggers in every process that starts one. A wait only sees events that are sent after it began.

## Services

Each has a version in memory, and any backend that fits the type can take its place.

| Option   | For                                                     | In memory        |
| -------- | ------------------------------------------------------- | ---------------- |
| `store`  | Paused runs, conversations and queued work              | `createStore()`  |
| `cache`  | Results of tools with a `cache`                         | `createCache()`  |
| `events` | `stop` and `nudge` for runs that are in other processes | `createEvents()` |
| `log`    | Your Pino logger, required                              |                  |

### Know and limit what it costs

```ts
const model = priced(gpt, { input: 1.25, output: 10, cached: 0.125 }); // for a million tokens
const chat = agent({ ...rest, model, limit: { cost: 0.5 } });

const { usage } = await app.run('chat', 'Hi'); // usage.cost
```

Lyen knows no prices, because they change and depend on your contract. `usage.cost` adds up all steps and the judge of a goal, but not subagents, which have a `usage` and a `limit` too. A limit is checked before each call of a model, so the last call can go over it. An agent with `limit.cost` rejects a model without a price. The metric `lyen.cost` of `@lyen/otel` counts every call, also those of subagents.

### Reuse the answers of a model

```ts
const model = cached(gpt, { cache, ttl: 60_000, log });
```

`cached` turns any model into one that gives the same answer to the same request: the same messages, tools, choice, format and settings. Only complete answers are kept. A kept answer has a usage of zero, so it does not count for `limit.tokens`. A cache that fails is logged and skipped. Pass `key` to separate answers, for example per customer: `model: ({ deps }) => cached(gpt, { cache, ttl, key: deps.customer.id })`.

## See what has happened

`app.runs()` has only runs that can go on. A history also remembers those that have ended, with each call of a tool or model in them:

```ts
import { createHistory } from '@lyen/core';
import { sqlite } from '@lyen/sqlite';

const db = sqlite('app.db');
const history = createHistory({ archive: db.archive, log });
const app = start({ agents: { chat }, store: db.store, history, log });

const failed = await history.list({ name: 'chat', status: 'failed', first: 20 });
const costs = await history.totals({ by: 'model', every: 86_400_000 });
```

| Method                          | What it does                                                                     |
| ------------------------------- | -------------------------------------------------------------------------------- |
| `history.list(filter)`          | Finds runs, the newest first, with what they used. `after` goes on               |
| `history.get(id)`               | Reads a run with its steps, and which step made which                            |
| `history.count(filter)`         | Counts the runs of each status                                                   |
| `history.totals({ by, every })` | Adds up calls, failures, times, tokens and cost, for example by model and day    |
| `history.delete({ user })`      | Removes the runs of a person, a conversation or one run                          |
| `history.prune({ age })`        | Removes old runs. The app also does it by itself, after `keep`, which is 30 days |

A filter takes `name`, `status`, `user`, `thread`, `tags`, `since` and `until`. The `user` and `thread` are those of the prompt of an agent. For anything else, give a run `tags`.

- The `archive` can be in another database than the `store`. Any process with the same one can read the history, also without an app.
- What runs got and returned is not kept, because it can be personal data. `content: true` keeps it, and `content: (text) => hide(text)` changes every text first. Long texts are cut, and files are only named by their size. The texts of errors are always kept.
- A run never fails because of its history. It waits for it at its end, for 5 seconds at most, and a problem is logged.
- It does not know who asks. Pass the `user` of your own session to `list`, and compare the one that `get` returns.

## Is it ready, is it healthy

```ts
const app = start({
  agents: { chat },
  store,
  cache,
  events,
  checks: { db: async () => db.query('SELECT 1') },
  log,
});

await app.ready(); // true
await app.health(); // { ok: true, checks: [{ id: 'store', ok: true, needed: true, time: 1 }, ...] }
```

`ready` says whether the app can take work: the store, the memory of its agents and your own `checks` answer. `health` checks the cache, the events and the history too, and says what is wrong. Neither ever rejects, and a check that does not answer within 2 seconds has failed. Lyen has no server, so call them from your own endpoint. Error texts can name hosts, so do not show them to the public.

## Show an answer while it is written

```ts
const stream = app.stream('chat', 'Hi');
for await (const text of stream.text()) process.stdout.write(text);
```

For an agent with an `output` schema, `stream.drafts()` gives the object as it grows. Every part of a draft is optional, because it can still be missing, and only `await stream.result` is checked by the schema.
