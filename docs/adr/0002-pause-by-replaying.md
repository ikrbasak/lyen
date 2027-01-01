# Pause by replaying the tool

`ask(question, schema)` pauses a run by throwing `SuspendedError`. Resuming runs the paused tool again from its start, and each `ask` returns the answer it already has. The caller writes one straight line of code with a typed answer, and a paused run is plain data that any store can hold. The price is that code before an `ask` runs again, so it must be safe to repeat. Agents and workflows save finished work, so only the paused tool is replayed.
