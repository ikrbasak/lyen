# @lyen/rag

## 0.3.0-alpha.1

### Patch Changes

- Updated dependencies [[`93ce7d2`](https://github.com/ikrbasak/lyen/commit/93ce7d2266203b21b31c2c4ff8cfb31ebeaf9e5b2cf5ff8a9a69e2d3d4377291), [`df8248a`](https://github.com/ikrbasak/lyen/commit/df8248aecc6bde52f81427644da6a012c9b7b8e87aaf32214df4e0bb0de155e3), [`07b21a4`](https://github.com/ikrbasak/lyen/commit/07b21a4ef0c2cd8c75d2e68626c96f66ff02e7b5d58ec51e5ea903837829ed52), [`978132f`](https://github.com/ikrbasak/lyen/commit/978132fd831a36d59164cde0e0e9d5ccdf5b26bbde1012e01df30145f6eef67d)]:
  - @lyen/core@0.3.0-alpha.1

## 0.3.0-alpha.0

### Minor Changes

- [#14](https://github.com/ikrbasak/lyen/pull/14) [`1d03e50`](https://github.com/ikrbasak/lyen/commit/1d03e5032bf63300e22cc7377aa4f1099c49b0aa6851883d8efb9331412ece4c) - `split` with `markdown` begins each piece of a long table with the names of its columns, so that a hit in the middle of it can be understood.

### Patch Changes

- Updated dependencies [[`4d0fefb`](https://github.com/ikrbasak/lyen/commit/4d0fefbd195f977a1d4518076863e05cb7ea2b3897df70d5572cc9fd4aba7db7)]:
  - @lyen/core@0.3.0-alpha.0

## 0.2.0

### Patch Changes

- Updated dependencies [[`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996), [`8c56413`](https://github.com/ikrbasak/lyen/commit/8c5641384956d0718e780b625c8ca3eb4a22c89f966261c4edb7857ec5f2500d), [`4778cf2`](https://github.com/ikrbasak/lyen/commit/4778cf2b44c1e5eda9d7ae30749049a34e984bcfd789fe97083200a89a57391c), [`6246893`](https://github.com/ikrbasak/lyen/commit/6246893faa49b32526de901a1355e95bb97d8d62eb44c97b03895a34927af996)]:
  - @lyen/core@0.2.0

## 0.1.0

### Minor Changes

- [`976a9e2`](https://github.com/ikrbasak/lyen/commit/976a9e2d583b6ff81f6d9901dc9422962cc0b13ef73be7ec23574e543c4ae6e3) - First release: make documents searchable by meaning, by keywords, or by both, so that names and codes are found too. Cuts plain text and Markdown, replaces changed documents, names the page of a hit, filters by typed values, and can let a model sort the hits. A search is a dependency, so each tool decides what the current user may find. `embed` and `similarity` work alone, without agents, with retries and an optional cache; a search embeds in the same way. `createKnowledge` keeps what agents and people learned, in scopes that cannot be left, with every version, and without losing a change when two write at once; `prune` removes old versions. `knowledgeTools` lets agents find, read, add and change entries, with approval if you want it.

### Patch Changes

- Updated dependencies [[`eda30ac`](https://github.com/ikrbasak/lyen/commit/eda30ac20c851cccb4eb9d02e722fd9543868c1a378e7ef91b30395efe5031b1), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`d4670eb`](https://github.com/ikrbasak/lyen/commit/d4670eb067370368bcf52016d862636f193949cc6287ef5ed3e915bd89c38531), [`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756), [`ebf4b47`](https://github.com/ikrbasak/lyen/commit/ebf4b473feddd11b01056d82745eb8a8b6b4f22c6bced3b5d809e670d7bcc8ad), [`d85f153`](https://github.com/ikrbasak/lyen/commit/d85f15333c46e9bcd4fafddda080b8113d5dbe759f1ceb76a466a4f42d7aa439), [`3fbe34f`](https://github.com/ikrbasak/lyen/commit/3fbe34f6e2c13ee4cbeec2b52f1fb48674ca6736aa9026d90127bd789b0e3ca6), [`666129d`](https://github.com/ikrbasak/lyen/commit/666129d82d6470fb7c8d38af2a91d908e22431fff8a1ee3812bc6e3dd7bbb37d), [`582f6be`](https://github.com/ikrbasak/lyen/commit/582f6be90d15ee4917010558a57c57baec8df9b4d0df4b5a8d54a777fd882221), [`20fa9d9`](https://github.com/ikrbasak/lyen/commit/20fa9d9043527893edcbd49ad80427e92f468c40d7009b41e04cd705863ae9b8), [`9b4b7d5`](https://github.com/ikrbasak/lyen/commit/9b4b7d56fd30baaf4551cadf83ae61b864a5540d646f46aaa0b4d642f66a8a0d), [`b635425`](https://github.com/ikrbasak/lyen/commit/b6354255a514bea8d2d57c970629c6a5ef20cd6b1525b12da68e4eca20ac9e09), [`8c05a16`](https://github.com/ikrbasak/lyen/commit/8c05a164add1a89d40cfaccfedea1e7d4844c7f76cd0c6f5d34e96445ad80459)]:
  - @lyen/core@0.1.0

## 0.1.0-beta.0

### Minor Changes

- [`976a9e2`](https://github.com/ikrbasak/lyen/commit/976a9e2d583b6ff81f6d9901dc9422962cc0b13ef73be7ec23574e543c4ae6e3) - First release: make documents searchable by meaning, by keywords, or by both, so that names and codes are found too. Cuts plain text and Markdown, replaces changed documents, names the page of a hit, filters by typed values, and can let a model sort the hits. A search is a dependency, so each tool decides what the current user may find. `embed` and `similarity` work alone, without agents, with retries and an optional cache; a search embeds in the same way. `createKnowledge` keeps what agents and people learned, in scopes that cannot be left, with every version, and without losing a change when two write at once; `prune` removes old versions. `knowledgeTools` lets agents find, read, add and change entries, with approval if you want it.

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

- [`976a9e2`](https://github.com/ikrbasak/lyen/commit/976a9e2d583b6ff81f6d9901dc9422962cc0b13ef73be7ec23574e543c4ae6e3) - First release: make documents searchable by meaning, by keywords, or by both, so that names and codes are found too. Cuts plain text and Markdown, replaces changed documents, names the page of a hit, filters by typed values, and can let a model sort the hits. A search is a dependency, so each tool decides what the current user may find. `embed` and `similarity` work alone, without agents, with retries and an optional cache; a search embeds in the same way. `createKnowledge` keeps what agents and people learned, in scopes that cannot be left, with every version, and without losing a change when two write at once; `prune` removes old versions. `knowledgeTools` lets agents find, read, add and change entries, with approval if you want it.

### Patch Changes

- Updated dependencies [[`d9f1699`](https://github.com/ikrbasak/lyen/commit/d9f169936c6b943aa7ceff625e11b278671d465326fe7e2342197349283cc756)]:
  - @lyen/core@0.1.0-alpha.0
