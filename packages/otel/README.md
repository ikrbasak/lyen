# @lyen/otel

Send the traces of a Lyen app to [OpenTelemetry](https://opentelemetry.io), and from there to Grafana, Datadog, Langfuse or any other backend that takes them.

```sh
pnpm add @lyen/core @lyen/otel @opentelemetry/api
```

Set up the OpenTelemetry SDK as for any Node app, then:

```ts
import { otel } from '@lyen/otel';

const app = start({ agents: { chat }, trace: otel(), log });
```

- Each tool, agent, workflow and model call is a span, nested as they call each other.
- A run belongs to the span that is active when it starts, such as that of a web request.
- Spans of other libraries, such as a database client, belong to the tool that used them.
- Models, token counts and tools have the names that OpenTelemetry defines for generative AI. The id of the run is `lyen.run`.

## Privacy

Inputs, messages and results are never sent. The text of an error is, so keep personal data out of error messages.
