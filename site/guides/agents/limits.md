---
title: Cost and limits
description: Know what a run costs, stop it in time, and do not pay twice for the same answer.
words: cost, budget, price, caching, cache, tokens, usage, limit, timeout, spend
---

## Count

Every reply has its `usage`:

```ts
const { usage } = await app.run('chat', 'Hi');
console.log(usage.input, usage.output, usage.cost);
```

`cost` is there once the model has a price.

## Price and limit

{{core#Know and limit what it costs|loose}}

Three limits work together: `limit.steps` stops an agent that goes in circles, `limit.tokens` and `limit.cost` stop one that reads too much, and `timeout` stops one that takes too long. All of them reject with an error, and the progress is kept, so `app.continue` can go on.

## Reuse answers

{{core#Reuse the answers of a model|loose}}

## Spend less

- Use a smaller model for guards, names and summaries.
- Return less from tools, with [`show`](/lyen/agents/tools/#what-the-model-reads).
- Keep the beginning of the instructions the same, so that the provider can reuse it.
- Shorten long runs with [`compact`](/lyen/memory/long-runs/).
- Limit how many runs each customer gets, with `limits` of a [worker](/lyen/workflows/queue/).
