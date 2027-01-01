# @lyen/ai-sdk

## 0.1.0-alpha.3

### Minor Changes

- 666129d: Use the speech and transcription models of AI SDK providers. `speaker` turns text into sound, and `listener` turns a recording into text, also while the person still talks. Their types, `Speaker` and `Listener`, are in `@lyen/core`, so you can also write your own.

### Patch Changes

- 20fa9d9: Half an answer is no longer taken for a whole one. When a stream ends before the provider says that the answer is complete, or the provider could not finish it, the model call fails, so `retry` and the next model work. Errors that a provider sends in the middle of a stream are now always an `Error` with its message, and what was sent is the `cause`.
- 20fa9d9: An agent with an `output` works with OpenAI and the servers that copy its API. OpenAI refused most schemas, because it only takes objects that say that they have no other properties. Schemas with optional properties are now sent without its strict mode. A provider that only promises some JSON, such as `createOpenAICompatible` without `supportsStructuredOutputs`, now reads the schema in the instructions.
- 20fa9d9: A run can go on with another provider in more cases. Calls with broken JSON no longer stop Google, ids such as `functions.look:0` no longer stop Anthropic and OpenAI, and an empty line before a call no longer stops Anthropic. A server that gives the same id to several calls works too.
- Updated dependencies [eda30ac]
- Updated dependencies [20fa9d9]
- Updated dependencies [ebf4b47]
- Updated dependencies [d85f153]
- Updated dependencies [3fbe34f]
- Updated dependencies [666129d]
- Updated dependencies [20fa9d9]
- Updated dependencies [9b4b7d5]
- Updated dependencies [b635425]
  - @lyen/core@0.1.0-alpha.3

## 0.1.0-alpha.2

### Patch Changes

- Updated dependencies
  - @lyen/core@0.1.0-alpha.2

## 0.1.0-alpha.1

### Patch Changes

- Updated dependencies [8c05a16]
  - @lyen/core@0.1.0-alpha.1

## 0.1.0-alpha.0

### Minor Changes

- 885db1e: First release: use any AI SDK provider or gateway as the model of an agent. `router` picks models by name from several providers, with names checked at compile time, and `adapt` turns a single model into a Lyen one. `embedder` does the same for embedding models, and its `id` names the `dimensions` you chose. `respond` turns a run into the stream that `useChat` reads, and `history` checks the messages it sends. `hosted` lets an agent use the tools that a provider runs itself, such as a web search, and their sources and files are in the reply and in the chat. Pictures in the results of tools reach the model in the way its provider takes them. A request that is too long for a model rejects with a `ContextError`, whatever words its provider uses.

### Patch Changes

- Updated dependencies [d9f1699]
  - @lyen/core@0.1.0-alpha.0
