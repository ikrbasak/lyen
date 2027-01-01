# @lyen/voice

## 0.1.0-alpha.3

### Minor Changes

- 4ba9ed1: Hold live spoken conversations. `createCall` connects a person to a model that hears and speaks, and `realtime` is that of the Realtime API of OpenAI. Each thing the person says starts an ordinary run of your agent, so tools, guards, approval, limits and memory work as always. People can interrupt, and the conversation then keeps only what they heard. Write a `Live` of your own for other providers.
- eda30ac: Let people hear your agents. `speak` reads an answer out while the agent still writes it, sentence by sentence and in order. When the person interrupts, the model and the tools stop too, and the conversation keeps only what was heard.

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
