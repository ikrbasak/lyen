---
title: Answers with data
description: Get an object that fits a schema instead of text.
words: structured output, json schema, object generation, zod, arktype, typed answer, extract
---

```ts
const triage = agent({
  id: 'triage',
  name: 'Triage',
  description: 'Sorts requests of customers',
  model,
  instructions: 'Sort the request.',
  output: z.object({
    kind: z.enum(['refund', 'delivery', 'other']),
    urgent: z.boolean(),
    summary: z.string(),
  }),
});

const desk = start({ agents: { triage }, deps: {}, log });
const { data } = await desk.run('triage', 'My lamp arrived broken!');

if (data.kind === 'refund' && data.urgent) {
  console.log(data.summary);
}
```

`data` has the type of the schema, and `text` has the same answer as JSON. If the answer does not fit, the model reads what is wrong and tries again, until the agent reaches its `limit`.

The agent can still call tools first. Only the last answer must fit the schema.

## Show it while it is written

```ts
const stream = desk.stream('triage', 'Where is my order?');
for await (const draft of stream.drafts()) {
  console.log(draft.kind ?? '…', draft.summary ?? '');
}
const { data: whole } = await stream.result;
```

Every part of a draft is optional, because it can still be missing. Only `whole` was checked by the schema.

## Schemas that providers can enforce

{{ai-sdk#Answers with data}}

## In a workflow

An agent with an `output` gives the next step typed data. See [Workflows](/lyen/workflows/workflows/).
