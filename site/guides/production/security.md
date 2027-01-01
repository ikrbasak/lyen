---
title: Security
description: What Lyen takes care of, what it keeps, and what you must do yourself.
words: secrets, auth, authentication, authorization, api key, permissions, privacy, multi tenant, gdpr, vulnerability
---

## Secrets

Lyen asks for no keys. Each one goes to the package that needs it, such as that of a model provider or a database, and you pass the finished client.

| Place              | Does it have your keys?                                               |
| ------------------ | --------------------------------------------------------------------- |
| What a model reads | No. `deps` are not sent, only the input and the results of tools      |
| The log and errors | No. They have ids, names and messages                                 |
| Traces             | No. Prompts and answers are left out too, unless you turn them on     |
| The store          | No. But `context` of a paused or queued run is saved as you passed it |

What follows from this:

- Read keys from the environment or a secret manager, in one place.
- Pass clients, and not keys: `deps: { bank }`, and not `deps: { bankKey }`.
- **Do not put secrets in `context`.** It is saved with the run. Put the id of the user there, and look the rest up.
- A tool that returns a secret shows it to the model, and keeps it in the conversation. `show` hides it only from the model. `pii()` finds keys too, but do not rely on that.
- An error that your own client throws is logged as it is. Check that it does not hold its request with the key in it.

Found a leak in Lyen itself? Please [report it privately](https://github.com/ikrbasak/lyen/security/advisories/new).

## The model is not on your side

Whatever a model reads can tell it what to do: a mail, a web page, the result of a tool. So decide by code and not by instructions.

- Take the user, the tenant and the rights from `session`, never from `input`. See [Dependencies](/lyen/start/dependencies/).
- Give an agent only the tools that it needs. One that reads strangers' texts should not also be able to send mail.
- Ask a person before anything that costs money or cannot be undone. See [People in the loop](/lyen/agents/people/).
- Run code that a model writes only in a [sandbox](/lyen/connect/sandbox/).
- [Guards](/lyen/agents/guards/) help, but they are a second line.

## Check who asks

{{core#Check who asks|loose}}

## Data of people

- `memory.delete({ user })` forgets everything about a person.
- [Cleaning up](/lyen/production/cleaning/) removes what is old.
- `pii()` takes personal data out before a model or the memory gets it.
- The store has whole conversations. Protect it like the rest of your data.
