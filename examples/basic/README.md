# First agent

An agent with two tools, which get the clients that they declare.

The model finds out who the user is and what time it is, and then greets them.

- `needs` says which clients a tool gets, and `deps` has those and nothing else.
- `Deps` also has a `mail` client that no tool needs, so `start` does not ask for it. Take `db` away from `start`, and the app does not compile.

## Output

```txt
Good morning, Ada! You are on the pro plan.
412 tokens in, 58 out
```
