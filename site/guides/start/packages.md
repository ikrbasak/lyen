---
title: Packages
description: What to install, and what each package is for.
words: install, npm, versions, channels, alpha, beta
---

`@lyen/core` has everything to build and run agents. It depends on no database, no vendor and no model. Each connection to the outside is a package of its own, so you install only what you use.

All packages have the same version. Keep them equal.

## Models

| Package                                | For                                                                          |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| [`@lyen/ai-sdk`](/lyen/agents/models/) | Models, embeddings and speech of every provider of the AI SDK, and `useChat` |
| [`@lyen/voice`](/lyen/connect/voice/)  | Agents that speak, and live calls                                            |

## Data

| Package                                       | For                                                   |
| --------------------------------------------- | ----------------------------------------------------- |
| [`@lyen/sqlite`](/lyen/production/storage/)   | Everything in one file, for one machine               |
| [`@lyen/postgres`](/lyen/production/storage/) | Everything in Postgres, with pgvector                 |
| [`@lyen/redis`](/lyen/production/storage/)    | Everything in Redis                                   |
| [`@lyen/rag`](/lyen/memory/search/)           | Search in documents, and knowledge that agents write  |
| [`@lyen/files`](/lyen/memory/search/)         | Text from HTML, PDF, Word, PowerPoint and Excel files |

## Tools and connections

| Package                                       | For                                                 |
| --------------------------------------------- | --------------------------------------------------- |
| [`@lyen/mcp`](/lyen/connect/mcp/)             | Tools of MCP servers, and your app as one           |
| [`@lyen/a2a`](/lyen/connect/a2a/)             | Agents of other frameworks, and yours for them      |
| [`@lyen/acp`](/lyen/connect/acp/)             | Agents in editors                                   |
| [`@lyen/chat`](/lyen/connect/chat-platforms/) | Slack, Microsoft Teams, Discord, Telegram, WhatsApp |
| [`@lyen/sandbox`](/lyen/connect/sandbox/)     | Programs and files in a container                   |
| [`@lyen/browser`](/lyen/connect/browser/)     | Web pages                                           |
| [`@lyen/skills`](/lyen/agents/skills/)        | `SKILL.md` files                                    |

## Quality

| Package                                   | For                                |
| ----------------------------------------- | ---------------------------------- |
| [`@lyen/evals`](/lyen/quality/evals/)     | Scores for answers, in CI and live |
| [`@lyen/otel`](/lyen/production/tracing/) | Traces and metrics                 |

## Versions

New versions come out on three channels:

```sh
pnpm add @lyen/core         # the newest stable version
pnpm add @lyen/core@beta    # what comes next
pnpm add @lyen/core@alpha   # the newest changes
```

What changed in this version is in its [release notes](https://github.com/ikrbasak/lyen/releases).
