---
title: Streaming
description: Show the answer while it is written, and what the agent does on the way.
words: stream text, events, tokens, progress, reconnect, sse
---

`app.stream` takes the same as `app.run`, and lets you follow the run.

```ts
const stream = app.stream('chat', 'Where should I go in May?');

for await (const text of stream.text()) {
  process.stdout.write(text);
}

const { usage } = await stream.result;
```

`text()` has only the words of this agent. `result` is what `app.run` returns, and it rejects if the run fails. Stopping the loop does not stop the run. Use `signal` or `app.stop(stream.id)` for that.

## All events

```ts
const events = app.stream('chat', 'Refund order 7');

for await (const event of events) {
  const where = event.path.join(' > ');
  if (event.type === 'start') console.log(`${where} begins with`, event.input);
  if (event.type === 'end') console.log(`${where} returned`, event.data);
  if (event.type === 'text') process.stdout.write(event.text);
}
```

| `type`           | When                                                        |
| ---------------- | ----------------------------------------------------------- |
| `start`          | A tool, an agent or a step begins                           |
| `end`, `fail`    | It has returned, or failed                                  |
| `text`           | A piece of the answer                                       |
| `reasoning`      | A piece of what the model thinks, if the provider shows it  |
| `message`        | A whole message is done                                     |
| `data`           | A tool has called `emit`                                    |
| `source`, `file` | The provider has found a page, or the model has made a file |

`path` holds the keys from the agent that was started down to what the event is from. So the words of a subagent can be told from those of the agent that called it.

## Progress of a tool

```ts
const load = tool({
  id: 'load',
  name: 'Load',
  description: 'Loads all orders',
  input: z.object({ pages: z.number() }),
  needs: [],
  run: async ({ input, emit }) => {
    for (let page = 1; page <= input.pages; page += 1) {
      emit({ page, of: input.pages });
    }
  },
});
```

Each `emit` arrives as an event of the type `data`.

## Join a run again

People reload pages. With the id of the run, another request can go on reading:

```ts
const again = app.follow('chat', stream.id);
for await (const text of again.text()) {
  process.stdout.write(text);
}
```

It begins with what has happened so far, and then goes on live. If the run is in another process, the app needs [`events`](/lyen/production/storage/).

## To the browser

`respond` of `@lyen/ai-sdk` turns a stream into what `useChat` reads. See [A chat in the browser](/lyen/connect/browser-chat/).

## With guards

If a [guard](/lyen/agents/guards/) checks the output, text is shown only once it was checked.
