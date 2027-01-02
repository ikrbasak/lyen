# @lyen/ai-sdk

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Use any [AI SDK](https://ai-sdk.dev) provider or gateway as the model of a Lyen agent: OpenAI, Anthropic, Google, OpenRouter and many more.

```sh
pnpm add @lyen/core @lyen/ai-sdk @ai-sdk/openai @ai-sdk/anthropic
```

## Several providers

`router` picks models by name. The part before the first slash is the key you chose, and a key you did not pass is a compile error.

```ts
import { anthropic } from '@ai-sdk/anthropic';
import { openai } from '@ai-sdk/openai';
import { router } from '@lyen/ai-sdk';

const model = router({ openai, anthropic });

const chat = agent({
  id: 'chat',
  name: 'Chat',
  description: 'Answers questions',
  instructions: 'Be brief.',
  // The second model is used if the first one fails before it answers.
  model: [model('anthropic/claude-sonnet-5-6'), model('openai/gpt-6.2-sol')],
  retry: { max: 2, delay: 500 },
});
```

A retry repeats only the model call that failed. Errors that would only happen again, such as a wrong key, are not retried. If the provider asks to wait longer than `delay`, the retry does, up to one minute. An answer that broke off in the middle counts as failed, even if its connection ended without an error.

The next model gets the whole conversation, also what another provider wrote. Ids of calls that Anthropic or OpenAI would refuse are changed for them, arguments that are not valid JSON are sent as `{ "invalid": "..." }`, and empty lines are left out.

## One model

```ts
import { adapt } from '@lyen/ai-sdk';

const model = adapt(openai('gpt-6.2-sol'));
```

## Answers with data

The `output` of an agent is sent as a JSON Schema, in the way each provider takes it:

- OpenAI only enforces a schema in which every property is required and has a type. Use `.nullable()` in place of `.optional()` for that. Any other schema is sent without `strict`, so the model can miss it, and then it gets another try.
- `createOpenAICompatible` only asks for some JSON by default. The schema is then part of the instructions. Set `supportsStructuredOutputs: true` if your server enforces schemas.
- To choose yourself, set `settings: { extra: { openai: { strictJsonSchema: true } } }`, or `openaiCompatible` in place of `openai`.

## Pictures in the results of tools

A tool can show a model pictures, with `attach` of `@lyen/core`. Providers take them in different ways, so `files` says how a model gets them:

| `files`   | What happens                                                                              |
| --------- | ----------------------------------------------------------------------------------------- |
| `result`  | They are part of the result. The default for the providers below                          |
| `message` | They follow in a message with the role `user` that says where they are from. Else default |
| `none`    | The model reads a line that says that there is a file. For models that take no pictures   |

```ts
const blind = adapt(groq('openai/gpt-oss-120b'), { files: 'none' });
const model = router({ openai, anthropic }, { files: 'message' }); // for all of its models
```

- `result` is the default for the message API of Anthropic, the Responses API of OpenAI and Azure, Amazon Bedrock, Google and Mistral. The others would get a picture as a very long text, or not at all. Behind a gateway the default is `message`.
- Nobody can ask a model whether it takes pictures. One that does not usually rejects the request, and then the next model of the agent gets it. So set `none` for such a model.
- PNG, JPEG, GIF and WebP are sent, and PDF as part of a `result`. For any other file the model reads a line.
- Files of a tool in the background always come in a message, and follow the same rules. Files that people send are passed on as they are.
- An address is passed on only if the provider says that it opens it. Nothing is downloaded.

## Tools that the provider runs

`hosted` passes on a tool that a provider runs itself, such as a web search:

```ts
import { adapt, hosted } from '@lyen/ai-sdk';

const news = agent({
  ...rest,
  model: adapt(openai('gpt-6.2-sol')),
  hosted: { web: hosted(openai.tools.webSearch({ searchContextSize: 'low' })) },
});

const { text, sources, files } = await app.run('news', 'What is new in Node?');
```

A tool that you have to run yourself, such as a shell, is a compile error.

An agent with models of several providers needs a tool of each. A model sees only those of its own provider, and works without the others:

```ts
model: [model('openai/gpt-6.2-sol'), model('anthropic/claude-sonnet-5-6')],
hosted: {
  web: hosted(openai.tools.webSearch()),
  search: hosted(anthropic.tools.webSearch_20250305()),
},
```

The provider is recognized by its name, or by the vendor in the id of a model behind a gateway. If you gave your provider another name, say so: `hosted(tool, { providers: ['mine'] })`. A tool of the provider that asks for approval fails the run, so turn that off in its settings.

## Embeddings

```ts
import { embedder } from '@lyen/ai-sdk';

const recall = { embedder: embedder(openai.embedding('text-embedding-3-small')), vectors };
const memory = createMemory({ store, recall });
```

## Sound

`speaker` and `listener` adapt the speech and transcription models of a provider:

```ts
import { listener, speaker } from '@lyen/ai-sdk';

const voice = speaker(elevenlabs.speech('eleven_flash_v2_5'), {
  voice: '21m00Tcm4TlvDq8ikWAM',
  format: 'mp3',
});
for await (const { data } of voice.speak('Hello there.', signal)) file.write(data);

const ear = listener(openai.transcription('gpt-transcribe'));
const text = await ear.listen({ data, media: 'audio/webm' }, signal);
```

[`@lyen/voice`](../voice) makes spoken conversations of them.

- `data` of a recording can also be the pieces as they come. Raw sound, `audio/pcm;rate=24000`, is then sent on while the person still talks, if the model can take it, so the text is there soon after the last word. Everything else is sent once it has ended.
- Raw sound that is sent as a whole becomes a WAV file first. It must have samples of 16 bits in one channel.
- A recording that comes in pieces can have up to 25 MB if it has to be sent as a whole.
- `language`, `speed` and `instructions` of `speaker` are ignored by providers that do not know them.
- What these models cost is not in the `usage` of a run.
- **OpenAI** shuts down all models of its speech API on January 6, 2027, so `openai.speech` is only good until then. Its transcription goes on.

## A chat in the browser

`respond` turns a run into the response that `useChat` of the AI SDK expects. Return it from a route of your own server:

```ts
import { history, respond } from '@lyen/ai-sdk';

export async function POST(req: Request) {
  const { id, messages } = await req.json();
  // An agent with memory reads the rest of the conversation from its own store.
  const last = history(messages.slice(-1));
  return respond(app.stream('chat', { messages: last, thread: id }));
}
```

Text, thoughts, sources, files and tool calls show up as usual. Besides that:

| In the browser               | What it is                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------- |
| `message.id`                 | The id of the run, for `app.stop`, `app.nudge` and `app.follow`                   |
| `data-question` in the parts | The run waits for a person. It has the `run` and the `question`, for `app.resume` |
| `data-progress` in `onData`  | What a tool passed to `emit`                                                      |

- For `resume: true`, return `respond(app.follow('chat', run))` from the route that `useChat` asks after a reload.
- `history` checks what the browser sent, and leaves out system messages. Without memory, pass all messages, but then a browser can make up what the agent said before.
- `history` keeps the files and sources that the browser sends back, but not what tools of the provider found, because the provider needs data that the browser never gets. An agent with memory keeps that too.
- The browser gets the full input and output of the tools, with pictures. `{ tools: false }` hides them. What `show` makes of a result is not part of it, so without memory a model gets the whole output back as text.
- Errors only say that something went wrong. Pass `error` to write your own texts.
- The run goes on when the browser goes away. To stop it instead, pass `{ signal: req.signal }` to `app.stream`.
- `chunks` gives the same pieces without a response, for example for a WebSocket.

### Tools that the browser runs

A tool that only asks is done by whoever answers, so the page can do what a server cannot:

```ts
const place = tool({
  id: 'place',
  name: 'Place',
  description: 'Finds out where the user is',
  input: z.object({}),
  needs: [],
  run: async ({ ask }) => ask({ tool: 'place' }, z.object({ city: z.string() })),
});
```

The page sees the `data-question` with the `tool`, does the work, and sends the result to a route of yours. That calls `app.resume('chat', run, result)`, or `app.answer(run, result)` for a run of a worker. The schema checks the result, but a browser can send anything that fits, so do not trust it more than what the user types. Check in the route that the run belongs to the user.

## Settings for one provider

```ts
settings: { temperature: 0, extra: { openai: { serviceTier: 'flex' } } }
```

## Good to know

- It works with models that follow version 4 of the AI SDK's model specification.
- Thoughts that are images are left out of the answer, and so is which words a source belongs to.
- Some providers return an image as the result of a tool and not as a file. It is then in the messages.
- A request that is too long for the model rejects with a `ContextError` of `@lyen/core`, with the error of the provider as its `cause`. Providers have no common code for this, so it is found by the words of the error. If yours uses others, its own error comes through.
- What nested agents say is not shown in a chat, only what they return.
- The type files of some AI SDK packages only compile with `skipLibCheck`.
