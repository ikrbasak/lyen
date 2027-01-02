# @lyen/evals

## 0.3.0-alpha.1

### Minor Changes

- [#15](https://github.com/ikrbasak/lyen/pull/15) [`93ce7d2`](https://github.com/ikrbasak/lyen/commit/93ce7d2266203b21b31c2c4ff8cfb31ebeaf9e5b2cf5ff8a9a69e2d3d4377291) - More of what an interface of your own needs:

  - `app.named(name)` finds a tool, agent or workflow by a name that is only known while the app runs, and runs, queues, answers, follows or restarts it. The input is checked against its schema.
  - `app.about(name)` tells the models, instructions, guards, limits and answer of an agent, and the input of every part.
  - `memory.notes` reads, corrects and removes what agents have noted about a person, and `memory.threads.all()` lists the conversations of everyone.
  - `app.crons.run(id)` queues the run of a schedule now, `app.crons.get(id)` reads one schedule, and both it and `list` have the `last` time with its run. The runs of schedules have the label `cron`, also in traces.
  - `monitor.get(run)` reads the scores of one run. Scores from before this version are only in `list`.

### Patch Changes

- Updated dependencies [[`93ce7d2`](https://github.com/ikrbasak/lyen/commit/93ce7d2266203b21b31c2c4ff8cfb31ebeaf9e5b2cf5ff8a9a69e2d3d4377291), [`df8248a`](https://github.com/ikrbasak/lyen/commit/df8248aecc6bde52f81427644da6a012c9b7b8e87aaf32214df4e0bb0de155e3), [`07b21a4`](https://github.com/ikrbasak/lyen/commit/07b21a4ef0c2cd8c75d2e68626c96f66ff02e7b5d58ec51e5ea903837829ed52), [`978132f`](https://github.com/ikrbasak/lyen/commit/978132fd831a36d59164cde0e0e9d5ccdf5b26bbde1012e01df30145f6eef67d)]:
  - @lyen/core@0.3.0-alpha.1

## 0.3.0-alpha.0

### Minor Changes

- [#14](https://github.com/ikrbasak/lyen/pull/14) [`20c69b5`](https://github.com/ikrbasak/lyen/commit/20c69b5cb3ab7a97ecc173ef180e793926895c02368749dc644d265e17dd1337) - More scorers that need no model:

  - `calls` also takes `never` and `max`, and without options it reads the `tools` of each case.
  - `worked` says how many tool calls did not fail.
  - `found` and `ranked` measure a search by the documents it should find.

  `faithful` and `enough` also accept `sources` that the run returns, and not only those of the case.

### Patch Changes

- Updated dependencies [[`4d0fefb`](https://github.com/ikrbasak/lyen/commit/4d0fefbd195f977a1d4518076863e05cb7ea2b3897df70d5572cc9fd4aba7db7)]:
  - @lyen/core@0.3.0-alpha.0

## 0.2.0

### Minor Changes

- [#9](https://github.com/ikrbasak/lyen/pull/9) [`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996) - Four more scorers: `correct` compares with the expected answer in any words, `enough` tells whether a search found what it takes to answer, `harmless` finds answers that could hurt someone, and `matches` looks for a text of some form.

### Patch Changes

- [#11](https://github.com/ikrbasak/lyen/pull/11) [`cfc1121`](https://github.com/ikrbasak/lyen/commit/cfc1121fa39adea80598fcfe0bfa026fbdd97f63e750bda6f5746cc7059b5942) - `evaluate` compiles again when its cases have different values. Before, scorers such as `includes()` only fitted if there was a single case.
- Updated dependencies [[`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996), [`8c56413`](https://github.com/ikrbasak/lyen/commit/8c5641384956d0718e780b625c8ca3eb4a22c89f966261c4edb7857ec5f2500d), [`4778cf2`](https://github.com/ikrbasak/lyen/commit/4778cf2b44c1e5eda9d7ae30749049a34e984bcfd789fe97083200a89a57391c), [`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996)]:
  - @lyen/core@0.2.0

## 0.1.0

### Minor Changes

- [`8a5cdc6`](https://github.com/ikrbasak/lyen/commit/8a5cdc6fbf485a096d12a99f24d552f85b089b3e92953b81f1c7618050255fdd) - First release: run agents, workflows and tools on a list of cases and score the results by rule, by meaning, by the tools that were called, or with a model as the judge. Set a minimum for each score, repeat cases, print a table, and compare two reports to find what got worse.

  - **Live runs.** `createMonitor` scores a share of the real runs in the background. Pass it to `app.watch`.
  - **Saved cases.** `createDataset` keeps cases in any store, checks them with a schema, and keeps every version.
  - **Conversations.** `converse` holds a whole conversation with an agent, and `actor` lets a model play the user.
  - **Feedback.** `createFeedback` keeps ratings, comments and corrections of users in any store. List them with filters, and turn corrected answers into cases.

### Patch Changes

- Updated dependencies [[`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`d4670eb`](https://github.com/ikrbasak/lyen/commit/d4670eb067370368bcf52016d862636f193949cc6287ef5ed3e915bd89c38531), [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756), [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad), [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439), [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6), [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d), [`582f6be`](https://github.com/ikrbasak/lyen/commit/582f6be90d15ee4917010558a57c57baec8df9b4d0df4b5a8d54a777fd882221), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d), [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09), [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459)]:
  - @lyen/core@0.1.0

## 0.1.0-beta.0

### Minor Changes

- [`8a5cdc6`](https://github.com/ikrbasak/lyen/commit/8a5cdc6fbf485a096d12a99f24d552f85b089b3e92953b81f1c7618050255fdd) - First release: run agents, workflows and tools on a list of cases and score the results by rule, by meaning, by the tools that were called, or with a model as the judge. Set a minimum for each score, repeat cases, print a table, and compare two reports to find what got worse.

  - **Live runs.** `createMonitor` scores a share of the real runs in the background. Pass it to `app.watch`.
  - **Saved cases.** `createDataset` keeps cases in any store, checks them with a schema, and keeps every version.
  - **Conversations.** `converse` holds a whole conversation with an agent, and `actor` lets a model play the user.
  - **Feedback.** `createFeedback` keeps ratings, comments and corrections of users in any store. List them with filters, and turn corrected answers into cases.

### Patch Changes

- Updated dependencies [[`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756), [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad), [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439), [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6), [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d), [`582f6be`](https://github.com/ikrbasak/lyen/commit/582f6be90d15ee4917010558a57c57baec8df9b4d0df4b5a8d54a777fd882221), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d), [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09), [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459)]:
  - @lyen/core@0.1.0-beta.0

## 0.1.0-alpha.3

### Patch Changes

- Updated dependencies [[`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad), [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439), [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6), [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d), [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d), [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09)]:
  - @lyen/core@0.1.0-alpha.3

## 0.1.0-alpha.2

### Patch Changes

- Updated dependencies:
  - @lyen/core@0.1.0-alpha.2

## 0.1.0-alpha.1

### Patch Changes

- Updated dependencies [[`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459)]:
  - @lyen/core@0.1.0-alpha.1

## 0.1.0-alpha.0

### Minor Changes

- [`8a5cdc6`](https://github.com/ikrbasak/lyen/commit/8a5cdc6fbf485a096d12a99f24d552f85b089b3e92953b81f1c7618050255fdd) - First release: run agents, workflows and tools on a list of cases and score the results by rule, by meaning, by the tools that were called, or with a model as the judge. Set a minimum for each score, repeat cases, print a table, and compare two reports to find what got worse.

  - **Live runs.** `createMonitor` scores a share of the real runs in the background. Pass it to `app.watch`.
  - **Saved cases.** `createDataset` keeps cases in any store, checks them with a schema, and keeps every version.
  - **Conversations.** `converse` holds a whole conversation with an agent, and `actor` lets a model play the user.
  - **Feedback.** `createFeedback` keeps ratings, comments and corrections of users in any store. List them with filters, and turn corrected answers into cases.

### Patch Changes

- Updated dependencies [[`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756)]:
  - @lyen/core@0.1.0-alpha.0
