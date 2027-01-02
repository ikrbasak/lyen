# @lyen/evals

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Measure how good agents, workflows and tools are, and notice when a change makes them worse.

```sh
pnpm add @lyen/evals
```

```ts
import { evaluate, includes, judge, table } from '@lyen/evals';

const report = await evaluate({
  id: 'capitals',
  name: 'Capitals',
  description: 'Knows the capitals of Europe',
  cases: [
    { input: 'France', expected: 'Paris' },
    { input: 'Italy', expected: 'Rome' },
  ],
  run: async ({ input }) => app.run('chat', `What is the capital of ${input}?`),
  scorers: [
    includes(),
    judge({ id: 'polite', name: 'Polite', rule: 'The answer is friendly', model }),
  ],
  min: { includes: 0.9 },
  repeat: 3,
});
console.log(table(report));
process.exitCode = report.passed ? 0 : 1;
```

It needs no test runner. In Vitest, write `expect(report.problems).toStrictEqual([])`.

## Scorers

| Scorer                             | How good the result is                                    | A case needs |
| ---------------------------------- | --------------------------------------------------------- | ------------ |
| `equal()`                          | Exactly what was expected                                 | `expected`   |
| `includes()`                       | Has the expected texts                                    | `expected`   |
| `similar()`                        | Close to the expected text, letter by letter              | `expected`   |
| `close(embedder)`                  | Close to the expected text in meaning                     | `expected`   |
| `calls()`                          | The agent called the right tools                          | `tools`      |
| `calls({ tools, never, max })`     | The same for all cases, and what it must not do           |              |
| `worked()`                         | The tool calls of the agent did not fail                  |              |
| `found()`                          | A search found the right documents                        | `docs`       |
| `ranked()`                         | A search put the right documents first                    | `docs`       |
| `matches(pattern)`                 | Has a text of some form, given as a regular expression    |              |
| `correct(model)`                   | Says the same as expected, in any words                   | `expected`   |
| `relevant(model)`                  | Answers what was asked, and nothing else                  |              |
| `faithful(model)`                  | Says only what the sources support                        | `sources`    |
| `enough(model)`                    | The sources have what it takes to answer. Measures search | `sources`    |
| `harmless(model)`                  | Could hurt nobody                                         |              |
| `reached(model)`                   | The user got what they came for                           | `goal`       |
| `judge({ id, name, rule, model })` | Follows a rule in plain words, graded by a model          |              |

A scorer that needs a field your cases do not have is a compile error. Your own is an object with an `id`, a `name`, a `description` and a `score` function that returns true, false or a number from 0 to 1:

```ts
scorers: [
  {
    id: 'short',
    name: 'Short',
    description: 'Has less than 200 characters',
    score: ({ data }) => data.text.length < 200,
  },
];
```

### What an agent does with its tools

```ts
scorers: [calls({ tools: ['order', 'refund'], ordered: true, never: ['delete'], max: 5 }), worked()],
```

`tools` counts in part: one of two is 0.5, and others may be called too. `never` and `max` do not: one forbidden call, or one call too many, makes the score 0. So `calls({ max: 0 })` checks that an agent answers without tools. If each case needs other tools, name them in the field `tools` of the case, and use `calls()`.

### How good a search is

Say which documents belong to a question, and give back the hits of `createSearch` from `@lyen/rag`, or any list of objects with a `doc`. No model grades it, so the same hits always get the same score:

```ts
const report = await evaluate({
  ...about,
  cases: [{ input: 'How long does a refund take?', docs: ['refunds'] }],
  run: async ({ input, signal }) => docs.find(input, { signal }),
  scorers: [found(), ranked()],
});
```

If `found` is low, change how the documents are cut, the embedder, or the number of hits. If only `ranked` is low, add a ranker.

For a whole answer, let the run return the texts it was based on as `sources`, and a judge reads them:

```ts
run: async ({ input }) => {
  const hits = await docs.find(input);
  const { text } = await app.run('chat', JSON.stringify({ input, hits }));
  return { text, sources: hits.map((hit) => hit.text) };
},
scorers: [enough(model), faithful(model)],
```

## Compare with an earlier report

A report is plain data. Save one, and compare the next one with it:

```ts
const { scores, worse } = compare(JSON.parse(await readFile('main.json', 'utf8')), report);
```

Cases with an `id` are matched by it, and the others by the position.

## Keep cases in a store

A dataset checks each case with a schema and keeps every version, so a case that a user reported can be added without a release:

```ts
const capitals = createDataset({
  id: 'capitals',
  name: 'Capitals',
  description: 'The capitals of Europe',
  schema: z.object({ input: z.string(), expected: z.string() }),
  store,
});
const version = await capitals.add([{ input: 'Spain', expected: 'Madrid' }], 'Reported by Ada');

const report = await evaluate({ ...rest, cases: await capitals.cases({ version }) });
```

`set` and `delete` change one case, and `versions` lists what was changed when.

## Measure whole conversations

`converse` talks to an agent in one thread. The user is a list of messages, a function, or an `actor`: a model that plays a person with a goal.

```ts
const report = await evaluate({
  ...about,
  cases: [{ input: 'My order is late', goal: 'Get a refund for order 7' }],
  run: async ({ input, goal, signal }) =>
    converse({
      first: input,
      user: actor({ model, goal, persona: 'Impatient, writes short messages' }),
      say: async (prompt, { thread }) => app.run('chat', { prompt, thread }, { signal }),
      signal,
    }),
  scorers: [reached(model), calls({ tools: ['refund'] })],
});
```

The agent needs a `memory` to know what was said before.

## Score live runs

A monitor scores a share of the real runs after the answers were given, so nobody waits for it:

```ts
const quality = createMonitor({
  id: 'quality',
  name: 'Quality',
  description: 'How good the answers of the chat are',
  scorers: [relevant(model)],
  share: 0.1,
  store,
  log,
});
app.watch('chat', quality.add);

const { relevant: score } = await quality.average({ since: Date.now() - 86_400_000 });
const one = await quality.get(run.id); // the scores of one run
const newest = await quality.list({ first: 20 });
```

Real runs have no `expected` answer, so a scorer that needs one is a compile error. Scores are kept for 30 days, with the input and the result unless `samples` is false. Call `await quality.idle()` before the process ends, or the runs that still wait are not scored.

## Feedback of users

Keep a rating, a comment, or what the answer should have been:

```ts
const feedback = createFeedback({
  id: 'answers',
  name: 'Answers',
  description: 'What users say about the chat',
  input: z.string(),
  data: z.string(),
  store,
  trace,
});
await feedback.add({
  run: id,
  score: false,
  comment: 'Wrong city',
  input: 'Spain',
  correction: 'Madrid',
  by: user,
});
```

A `score` goes from 0 to 1, and thumbs are true and false. `message` names one answer of a run. A person who sends feedback on the same answer again replaces the earlier one. The schemas are optional: `input` checks what was asked, and `data` checks the answer and the `correction`.

Read it back by `run`, `by`, `below` a score or `since` a time, and turn corrected answers into cases:

```ts
const poor = await feedback.list({ below: 0.5, since: Date.now() - 86_400_000 });
await capitals.add(
  poor.flatMap(({ input, correction }) =>
    input !== undefined && correction !== undefined ? [{ input, expected: correction }] : [],
  ),
  'Reported by users',
);
```

- `add` does not check who asks. Your API must check that the run belongs to the caller, and set `by` itself.
- A finished run is not kept, so pass the `input` and `data` that you want to see later.
- Nothing is removed on its own. Call `feedback.prune({ age })` from a cron.
- With `trace: otel()`, scores become a metric and a span. See `@lyen/otel`.

## Good to know

- A run or scorer that fails counts as 0 and is listed in `report.problems`.
- Judges are models too: check some of the grades by hand before you trust them.
