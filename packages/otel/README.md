# @lyen/otel

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Send the traces of a Lyen app to [OpenTelemetry](https://opentelemetry.io), and from there to Grafana, Datadog, Langfuse or any other backend that takes them.

```sh
pnpm add @lyen/core @lyen/otel @opentelemetry/api
```

Set up the OpenTelemetry SDK, for traces and for metrics if you want both, as for any Node app, then:

```ts
import { otel } from '@lyen/otel';

const app = start({ agents: { chat }, trace: otel(), log });
```

- Each tool, agent, workflow and model call is a span, nested as they call each other.
- A run belongs to the span that is active when it starts, such as that of a web request.
- Spans of other libraries, such as a database client, belong to the tool that used them.
- Models, agents, token counts and tools have the names that OpenTelemetry defines for generative AI. The id of the run is `lyen.run`.

## Tags

Label a run to find it again, for example by plan or experiment:

```ts
await app.run('chat', 'Hi', { tags: { plan: 'free', prompt: 'v2' } });
```

Every span of the run gets them as `lyen.tag.plan` and `lyen.tag.prompt`. `queue` and `say` take them too, and the run keeps them while it waits. A run that was not queued needs them again with `resume`. Metrics do not get them, because each new value would make another series. They are sent as they are, so leave out personal data.

## Metrics

| Name                               | What it counts                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `gen_ai.client.operation.duration` | Seconds of each call of a model, agent, tool or workflow, with `error.type` if it failed |
| `gen_ai.client.token.usage`        | Tokens of each call of a model, `input` and `output` apart                               |
| `lyen.cost`                        | What the models cost, if they have a price. See `priced` in `@lyen/core`                 |
| `lyen.feedback`                    | Scores from 0 to 1 that users gave, by `gen_ai.evaluation.name`                          |

They hold names only, never ids of runs or users. A tool that pauses is counted once it has finished, without the time before the pause.

## Feedback of users

Pass the same tracer to `createFeedback` of `@lyen/evals`:

```ts
const trace = otel();
const feedback = createFeedback({ ...rest, store, trace });
```

Each feedback is a short span with the score and `lyen.run`, the id of the run it is about. It belongs to the request that sent it, not to the trace of the run. Its comment is only sent with `content`, and who wrote it only with `owner`. Someone who changes an opinion is counted again.

## Prompts and answers

They are not sent unless you ask for them, because they can hold personal data. The text of an error always is.

```ts
const trace = otel({
  content: (text) => text.replaceAll(/\S+@\S+/gu, '[mail]'),
  owner: true,
});
```

- `content` sends the instructions, messages and answers of models and agents, and what tools get and return. `true` sends them as they are. A function changes every text first, also those of errors, but not the names of fields. If it throws, nothing of them is sent, and the span has `lyen.content: "failed"`.
- `owner` sends the `thread` and `user` of a prompt as `gen_ai.conversation.id` and `user.id`, and who gave feedback as `user.id`.
- Guards do not change what a trace shows, so an answer that a guard blocked is in it.
- Files are only named, also in what a tool returns if they have the form of a message file. A picture in another field of a result is sent whole. Also only named is long encoded data in what tools of the provider found. The calls are in the answer of the model and have no separate span; the span of the model counts them in `lyen.hosted`.
- Each step of an agent sends the whole conversation again, so long ones make large spans. The OpenTelemetry SDK can limit the length of attributes, which cuts them off.
