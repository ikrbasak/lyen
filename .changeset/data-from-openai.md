---
'@lyen/ai-sdk': patch
---

An agent with an `output` works with OpenAI and the servers that copy its API. OpenAI refused most schemas, because it only takes objects that say that they have no other properties. Schemas with optional properties are now sent without its strict mode. A provider that only promises some JSON, such as `createOpenAICompatible` without `supportsStructuredOutputs`, now reads the schema in the instructions.
