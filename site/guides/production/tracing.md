---
title: Traces and metrics
description: See every step of a run in the tool that you already use, through OpenTelemetry.
words: opentelemetry, observability, logging, logs, langfuse, metrics, spans, otel, pino, datadog, grafana
---

{{otel#@|loose}}

## The log

`start` takes your Pino logger. Lyen adds the run and the tool to each line, and says what went wrong, what was tried again and what a provider warned about. Conversations are not in it.

```ts
import { pino as logger } from 'pino';

const quiet = start({ agents: { chat }, deps: {}, log: logger({ level: 'warn' }) });
```

In a tool, use the `log` that `run` gets, so that your lines have the run too.
