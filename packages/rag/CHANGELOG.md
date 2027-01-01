# @lyen/rag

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

- 976a9e2: First release: make documents searchable by meaning, by keywords, or by both, so that names and codes are found too. Cuts plain text and Markdown, replaces changed documents, names the page of a hit, filters by typed values, and can let a model sort the hits. A search is a dependency, so each tool decides what the current user may find. `embed` and `similarity` work on their own, without agents, with retries and an optional cache; a search embeds in the same way. `createKnowledge` keeps what agents and people learned, in scopes that cannot be left, with every version, and without losing a change when two write at once; `prune` removes old versions. `knowledgeTools` lets agents find, read, add and change entries, with approval if you want it.

### Patch Changes

- Updated dependencies [d9f1699]
  - @lyen/core@0.1.0-alpha.0
