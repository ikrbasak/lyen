---
'@lyen/ai-sdk': minor
---

First release: use any AI SDK provider or gateway as the model of an agent. `router` picks models by name from several providers, with names checked at compile time, and `adapt` turns a single model into a Lyen one. `embedder` does the same for embedding models, and its `id` names the `dimensions` you chose. `respond` turns a run into the stream that `useChat` reads, and `history` checks the messages it sends.
