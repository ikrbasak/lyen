# @lyen/providers

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

The APIs of model providers as local servers, for tests of the real packages of the AI SDK without a key: `openai` (Responses), `compatible` (Chat Completions, which most gateways copy), `anthropic` (Messages) and `google` (`streamGenerateContent`).

```ts
import { connect, serve } from '@lyen/providers';

const { url, requests, refused, close } = await serve('anthropic', [
  { say: [{ think: 'I need the weather.' }, { call: 'weather', input: { city: 'Rome' } }] },
  { say: [{ text: 'It is sunny.' }] },
]);
const model = adapt(await connect('anthropic', url));
await close();
```

A server answers a wrong request with status 400 in the words of its provider, and keeps the reason in `refused`: a call without its result, thoughts that it never sent, a schema that strict mode does not take, or an unknown field. When a test fails because of that, the request is wrong, so do not relax the check. The one exception is a rule that the real API does not have.

`cut` ends an answer early: the connection breaks, the response ends as if all was sent, it stays open, or an error follows. `bytes` sends the answer in chunks of that size, also in the middle of a letter. `arrived` and `left` wait for a request and for a client that goes away, so no test has to wait for time. This package is private.

`serveVoice` is the part of OpenAI that has to do with sound: speech, transcription and live sessions over WebSocket. `connectVoice` connects the real package to it. Sound that is not silence counts as speech, and silence after it ends the turn, so a test says something by sending bytes. `hears` is what is understood, and `answers` what the model says, a tenth of a second for each word.
