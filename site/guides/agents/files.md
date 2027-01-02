---
title: Pictures and files
description: Show a model photos, charts and scans, and use the tools that the provider runs.
words: image, picture, vision, multimodal, attachment, web search, code interpreter, hosted tools
---

## From a person

```ts
import { readFile } from 'node:fs/promises';

const photo = await readFile('lamp.jpg');

await app.run('chat', {
  messages: [
    {
      role: 'user',
      content: [
        { type: 'text', text: 'What is broken here?' },
        { type: 'file', media: 'image/jpeg', data: photo.toString('base64') },
      ],
    },
  ],
});
```

`data` is base64 text or an address. Which files a model can read depends on the model.

## From a tool

{{core#Pictures and files in results|loose}}

### What each provider does

{{ai-sdk#Pictures in the results of tools|loose}}

## Searches that the provider runs

{{core#Tools that the provider runs|loose}}
