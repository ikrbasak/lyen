# Agents and workflows are tools

An agent and a workflow implement the same `Tool` interface as a plain tool: an id, an input schema, `needs` and `run`. Anything that accepts a tool therefore accepts all three, so subagents and nested workflows need no wrapper, and the typed `needs` of the whole tree reach `start`. The price is that everything streams, pauses and traces through one shared scope, which has to suit all three.

## Considered options

- Separate registries and wrapper steps for each kind, as Mastra does. It gives each kind its own API, but needs glue such as `createStep(agent)` and loses the types of nested dependencies.
