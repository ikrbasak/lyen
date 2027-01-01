---
title: Subagents
description: Agents that call other agents, each with its own model, tools and limits.
words: multi agent, supervisor, handoff, delegate, orchestrator, network, swarm, team of agents
---

An agent is a tool, so another agent can call it:

```ts
const research = agent({
  id: 'research',
  name: 'Research',
  description: 'Finds facts about a topic and returns them with their source',
  model: small,
  instructions: 'Find the facts. Answer with a short list.',
  tools: { user, order },
  limit: { steps: 10 },
});

const writer = agent({
  id: 'writer',
  name: 'Writer',
  description: 'Writes reports',
  model,
  instructions: 'Let research find the facts, then write the report.',
  tools: { research },
});

const office = start({ agents: { writer }, deps: { db }, log });
```

`writer` sees only the answer of `research`, and not all it has read. That keeps its conversation short. `start` asks for `db`, because `research` needs it, although `writer` has no such tool itself.

## Why use one

- **Less to read.** Long results of tools stay with the subagent.
- **A smaller model** for the simple part.
- **Work at the same time.** A model that calls three subagents in one step gets three at once.
- **Fewer rights.** Only the subagent has the tool that writes.

For steps that are always the same, a [workflow](/lyen/workflows/workflows/) is cheaper and easier to follow than an agent that decides them anew each time.

## Typed answers

With an [`output`](/lyen/agents/output/), a subagent returns data instead of text. The agent that calls it reads it as JSON.

## Good to know

- Each agent has its own `usage` and `limit`. `usage` of the writer does not include the research.
- A question of a subagent pauses the whole run, and the answer finds its way back.
- In a stream, `path` says which agent an event is from.
- With `background: true`, the agent goes on while the subagent works. See [Slow tools](/lyen/agents/background/).
- For agents of other companies and frameworks, see [A2A](/lyen/connect/a2a/).
