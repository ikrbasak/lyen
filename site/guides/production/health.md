---
title: Health
description: Tell a load balancer whether the app can take work.
words: health check, readiness, liveness, kubernetes, probe
---

{{core#Is it ready, is it healthy|loose}}

```ts
async function health(): Promise<Response> {
  return new Response(null, { status: (await app.ready()) ? 200 : 503 });
}
```
