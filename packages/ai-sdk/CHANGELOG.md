# @lyen/ai-sdk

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
