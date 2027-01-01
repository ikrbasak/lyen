---
'@lyen/ai-sdk': patch
---

Half an answer is no longer taken for a whole one. When a stream ends before the provider says that the answer is complete, or the provider could not finish it, the model call fails, so `retry` and the next model work. Errors that a provider sends in the middle of a stream are now always an `Error` with its message, and what was sent is the `cause`.
