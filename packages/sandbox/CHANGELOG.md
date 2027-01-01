# @lyen/sandbox

## 0.1.0-alpha.3

### Patch Changes

- d8d3e53: Writing a file in a Docker sandbox no longer hangs now and then until its time limit. Docker sometimes loses the end of the input, so a write is now done once all bytes have come.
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

- 4489aff: First release: one type for a place where programs run and files are kept, sandboxes in Docker that begin without network, rights and variables, a plain folder for trusted work on your own machine, tools with which agents run programs and read, write, change, list and search files, and test cases for backends of your own.

### Patch Changes

- Updated dependencies [d9f1699]
  - @lyen/core@0.1.0-alpha.0
