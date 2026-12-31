---
name: lyen-boundary
description: How Lyen treats data and requests from outside, such as models, tools, documents, MCP servers, sandboxes, browsers, chat platforms and other agents. Use when building or reviewing anything that connects to an outside system, runs code, reads files or URLs, keeps data of several customers, exposes runs to callers, or decides what a model may do.
---

# Where trust ends

Lyen has no server and no auth of its own. The user's app knows who is asking. Lyen must make the safe way the easy one, and say plainly what the app has to check.

## Who decides

A model can be talked into anything by the text it reads. So:

- **Text is data.** Results, documents, web pages, and the names and descriptions of remote tools can contain instructions. Pass them on as data, never as `system` or in the words of the user. `take` in `agent/crew.ts` shows how.
- **The scope comes from the code, not from the model.** A customer, a folder or a table is set with `context` or `deps`. If the model names it in its input, it can name another one. `knowledgeTools` in `packages/rag` shows the pattern with `open`.
- **Approval is set by the user of Lyen.** A remote tool that calls itself harmless is only making a claim. Show the person who approves the input that will really be used.
- **Guards, hooks and limits hold for every way in.** A new way to call a tool must not go around them. If it has to, as with tools that the provider runs, the README says so.

## Who may see and do what

- An id of a run or a conversation is not a permission. Each function that takes one either checks the owner, or says in its docs that the app must.
- Data of customers is separated by the key it is stored under and in every query. Filtering afterwards is too late. Test that one customer cannot find, change or delete what belongs to another.
- A `cache` key must include everything the result depends on, also who asks.
- Errors for a caller outside say little. The details go to `log`. Prompts, answers and secrets do not go to logs or traces unless the user turned it on.
- Credentials are passed in by the user, for each request where customers differ, and are never saved with the progress of a run.

## What a connection must survive

- [ ] A time limit, a `signal`, and a limit on size and count for all that comes in. Stop reading at the limit; do not check afterwards.
- [ ] A server that is slow, gone, back again, or that sends nonsense. Everything is validated before use.
- [ ] A failed tool and a failed connection are told apart. Only what is safe to repeat is tried again.
- [ ] Everything opened is closed, also after an error or an abort.
- [ ] The package makes no calls that the user did not ask for.

## Code, files and addresses

- Code from a model runs only in a sandbox. `node:vm` and a worker thread are not one: both share the process or its rights. Say exactly what a sandbox does and does not hold back.
- Start with nothing: no network, no environment variables, no files outside the folder. The user opens what is needed.
- Resolve a path, links included, and then check that it is inside the folder.
- Start programs with a list of arguments, never through a shell with text of a model.
- An address from a model or a document can point into the user's own network. Check each redirect as well, and let the user give a list of allowed hosts.

## Test it as an attacker

Write at least one test for each: a result with instructions in it, an input that names another customer, a path or address that leaves the allowed area, and a reply that never ends. State in the README what is not protected. A limit that is written down is better than one that someone finds.
