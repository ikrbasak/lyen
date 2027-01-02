---
title: Coding agents
description: Give Claude Code, Cursor and others these pages in a form that they can read.
words: llms.txt, cursor, claude code, copilot, coding agent, AGENTS.md, markdown
---

Every page of this site is also plain Markdown, without navigation and scripts.

| Address                                                | What is in it                        |
| ------------------------------------------------------ | ------------------------------------ |
| [`/lyen/llms.txt`](/lyen/llms.txt)                     | All pages with one line about each   |
| [`/lyen/llms-full.txt`](/lyen/llms-full.txt)           | All guides and examples in one file  |
| [`/lyen/llms-reference.txt`](/lyen/llms-reference.txt) | All functions, options and types     |
| Any page with `.md` at its end                         | That page, such as `agents/tools.md` |

On each page, press <kbd>c</kbd> to copy it as Markdown, or <kbd>u</kbd> to copy its address.

## Tell your agent

Put this into the `AGENTS.md` or `CLAUDE.md` of your project:

```md
## Lyen

This app uses Lyen for agents and workflows.

- Read https://ikrbasak.github.io/lyen/llms.txt and then the pages that fit the task. It is newer than what you know.
- Tools list their clients in `needs` and get them in `deps`. Never close over a client, and never cast.
- Who is asking comes from `session` in the context of the run, never from the input of a tool.
- Work that must not happen twice goes in `step`.
- Run the type checker after each change. A missing dependency is a compile error.
```

The types tell an agent most of the rest: a wrong option or a missing client does not compile, so it notices by itself.

## Agents that use your app

To offer your own tools to coding agents, make your app an [MCP server](/lyen/connect/mcp/). To talk to your agent in an editor, use [ACP](/lyen/connect/acp/).
