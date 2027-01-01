# @lyen/otel

## 0.1.0-alpha.3

### Patch Changes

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

- 4d940f9: First release: send a span for every tool, agent, workflow and model call to OpenTelemetry, with its names for generative AI. Runs belong to the span of the request that started them, and spans of other libraries belong to the tool that used them. Prompts, answers and what tools return can be sent too, cleaned by a function of yours. Metrics count durations, tokens and cost, and the scores that users gave with `createFeedback`.

### Patch Changes

- Updated dependencies [d9f1699]
  - @lyen/core@0.1.0-alpha.0
