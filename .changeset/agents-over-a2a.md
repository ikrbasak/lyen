---
'@lyen/a2a': minor
---

Use agents of other frameworks over version 1.0 of the Agent2Agent protocol, and offer your own to them. `createClient` makes a remote agent a tool: it streams, pauses the run with the questions of the agent, cancels its task when the run stops, and finds the task again after a crash. `createServer` answers web requests and describes the agent. Tasks stream, go on after a restart, ask the caller or wait for your side, and can be cancelled. Callers can be told at an address of theirs when a task changes.
