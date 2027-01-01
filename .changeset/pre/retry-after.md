---
'@lyen/core': patch
---

`retry` waits as long as the server of a model asks for in a `retry-after` header, if that is longer than `delay`, up to one minute. Until now all tries could be used up before a rate limit was over.
