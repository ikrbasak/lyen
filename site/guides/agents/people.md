---
title: People in the loop
description: Let a person approve, answer or choose, minutes or days later.
words: human in the loop, hitl, approval, approve, confirm before running tool, ask, suspend, resume, pause, SuspendedError, nudge
---

Agents should not do everything alone. A run can pause, ask a person, and go on when the answer comes. Meanwhile it is only a row in your store. No process waits.

## Approve a tool

```ts
const pay = tool({
  id: 'pay',
  name: 'Pay back',
  description: 'Pays money back to a customer',
  input: z.object({ order: z.string(), amount: z.number() }),
  needs: ['bank'],
  approve: ({ input }) => input.amount > 100,
  run: async ({ input, deps }) => deps.bank.refund(input.order, input.amount),
});
```

`approve: true` asks each time. A function decides by the input and the clients. The tool has not started when the question comes, and it gets exactly the input that the person has seen.

## Ask a question

A tool can ask for more than yes or no, at any point:

```ts
const book = tool({
  id: 'book',
  name: 'Book a room',
  description: 'Books a room in a hotel',
  input: z.object({ city: z.string() }),
  needs: [],
  run: async ({ input, ask }) => {
    const room = await ask(
      { text: `Which room in ${input.city}?`, options: ['single', 'double'] },
      z.enum(['single', 'double']),
    );
    return `Booked a ${room} room`;
  },
});
```

The question can be any plain data, because you show it. The answer must fit the schema. Put work that comes before an `ask` in a [`step`](/lyen/agents/tools/#do-work-only-once), because the tool starts again from the top once the answer is there.

## Answer

The run rejects with a `SuspendedError`, which has the `id` of the run and the `question`:

```ts
import { SuspendedError } from '@lyen/core';

const desk = agent({ ...rest, tools: { pay, book } });
const office = start({ agents: { desk }, deps: { bank }, store, log });

try {
  await office.run('desk', 'Pay $240 back for order 7');
} catch (error) {
  if (!(error instanceof SuspendedError)) {
    throw error;
  }
  console.log(error.id, error.question);
}
```

Save the `id`, show the question, and go on whenever the answer comes, also in another process:

```ts
const waiting = (await office.runs()).filter(({ status }) => status === 'paused');

for (const { id } of waiting) {
  const { text } = await office.resume('desk', id, true);
  console.log(text);
}
```

For an approval, the answer is `true` or `false`. If a person declines, the model reads that and can suggest something else.

:::caution
`resume` and `answer` do not know who calls them. Check that the run belongs to the person. See [Security](/lyen/production/security/#check-who-asks).
:::

## In the background

A queued run that asks something lets go of its worker. `app.answer(id, value)` hands the answer in, and a worker goes on. See [Queue and schedules](/lyen/workflows/queue/).

## In a chat

[Chat platforms](/lyen/connect/chat-platforms/) show an approval as buttons, and `useChat` gets it as a part of the message. See [A chat in the browser](/lyen/connect/browser-chat/).

## Correct an agent while it works

`nudge` sends a message that the agent reads before its next step:

```ts
const run = office.stream('desk', 'Sum up all orders');
await office.nudge(run.id, 'Only those from this year.');
```
