---
'@lyen/ai-sdk': patch
---

A run can go on with another provider in more cases. Calls with broken JSON no longer stop Google, ids such as `functions.look:0` no longer stop Anthropic and OpenAI, and an empty line before a call no longer stops Anthropic. A server that gives the same id to several calls works too.
