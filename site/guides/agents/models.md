---
title: Models
description: Any provider of the AI SDK, several at once, and a second one for when the first fails.
words: provider, openai, anthropic, claude, gemini, google, openrouter, ollama, vllm, llm, api key, fallback model, retry, gateway, router, local model
---

`@lyen/ai-sdk` turns a model of the [AI SDK](https://ai-sdk.dev) into one for Lyen. Install it with the package of your provider:

```sh
pnpm add @lyen/ai-sdk @ai-sdk/openai
```

```ts
import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';

const gpt = adapt(openai('gpt-6.2-sol'));
const helper = agent({ ...rest, model: gpt });
```

## Keys

The package of each provider reads its key from the environment, such as `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`. The [documentation of the AI SDK](https://ai-sdk.dev/providers) has the name for each provider.

- Lyen never sees the key. It stays in the package of the provider.
- It is not in the log, in errors, in traces, in saved runs or in what a model reads.
- To pass it yourself, for example from a secret manager, use the function of the provider: `createOpenAI({ apiKey })`.

Call models only from a server. A key in code for the browser can be read by everyone.

## Several providers

`router` picks models by name. The part before the first slash is the key that you chose, and a key that you did not pass is a compile error.

```ts
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { router } from '@lyen/ai-sdk';

const pick = router({ openai, anthropic });

const steady = agent({
  ...rest,
  // The second model is used if the first one fails before it answers.
  model: [pick('anthropic/claude-sonnet-5-6'), pick('openai/gpt-6.2-sol')],
  retry: { max: 2, delay: 500 },
});
```

A retry repeats only the call that failed. Errors that would only happen again, such as a wrong key, are not retried. If the provider asks to wait longer than `delay`, the retry does, up to one minute. An answer that broke off in the middle counts as failed.

The next model gets the whole conversation, also what another provider wrote.

## A model for each run

```ts
const fair = agent({
  ...rest,
  needs: ['session'],
  model: ({ deps }) => (deps.session.team === 'pro' ? model : small),
});
```

## A server of your own

Everything that speaks the API of OpenAI works, such as vLLM, Ollama or LM Studio:

```ts
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';

const local = createOpenAICompatible({ name: 'local', baseURL: 'http://localhost:11434/v1' });
const own = agent({ ...rest, model: adapt(local('qwen3')) });
```

## Answers with data

{{ai-sdk#Answers with data}}

## Settings for one provider

{{ai-sdk#Settings for one provider|loose}}

## Good to know

{{ai-sdk#Good to know|loose}}

## Write your own

A model is an object with an `id` and a `stream`. The type [`Model`](/lyen/reference/core/types/#model) says what it must send. You need this only for a service that the AI SDK does not know.
