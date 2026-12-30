# @lyen/evals

Measure how good agents, workflows and tools are, and notice when a change makes them worse.

```sh
pnpm add -D @lyen/evals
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
| `calls({ tools })`                 | The agent called the right tools, in order with `ordered` |              |
| `relevant(model)`                  | Answers what was asked, and nothing else                  |              |
| `faithful(model)`                  | Says only what the sources support                        | `sources`    |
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

## Compare with an earlier report

A report is plain data. Save one, and compare the next one with it:

```ts
const { scores, worse } = compare(JSON.parse(await readFile('main.json', 'utf8')), report);
```

## Good to know

- A run or scorer that fails counts as 0 and is listed in `report.problems`.
- Judges are models too: check some of their grades by hand before you trust them.
