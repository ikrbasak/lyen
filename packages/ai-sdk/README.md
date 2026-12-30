# @lyen/ai-sdk

Use any [AI SDK](https://ai-sdk.dev) provider or gateway as the model of a Lyen agent: OpenAI, Anthropic, Google, OpenRouter and many more.

```sh
pnpm add @lyen/core @lyen/ai-sdk @ai-sdk/openai @ai-sdk/anthropic
```

## Several providers

`router` picks models by name. The part before the first slash is the key you chose, and a key you did not pass is a compile error.

```ts
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { router } from '@lyen/ai-sdk';

const model = router({ openai, anthropic });

const chat = agent({
  id: 'chat',
  name: 'Chat',
  description: 'Answers questions',
  instructions: 'Be brief.',
  // The second model is used if the first one fails before it answers.
  model: [model('anthropic/claude-sonnet-5-6'), model('openai/gpt-5')],
  retry: { max: 2, delay: 500 },
});
```

A retry repeats only the model call that failed. Errors that would only happen again, such as a wrong key, are not retried.

## One model

```ts
import { adapt } from '@lyen/ai-sdk';

const model = adapt(openai('gpt-5'));
```

## Embeddings

```ts
import { embedder } from '@lyen/ai-sdk';

const recall = { embedder: embedder(openai.embedding('text-embedding-3-small')), vectors };
const memory = createMemory({ store, recall });
```

## Settings for one provider

```ts
settings: { temperature: 0, extra: { openai: { serviceTier: 'flex' } } }
```

## Good to know

- It works with models that follow version 4 of the AI SDK's model specification.
- Tools that a provider runs itself, sources and generated files are left out of the answer.
- The type files of some AI SDK packages only compile with `skipLibCheck`.
