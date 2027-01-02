# @lyen/voice

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Let people talk to your agents and hear the answers.

```sh
pnpm add @lyen/voice
```

The package gets and gives sound as bytes. The microphone, the player and the connection to the person are yours.

## Read an answer out

`speak` turns the answer of an agent into sound while the agent still writes it:

```ts
import { listener, speaker } from '@lyen/ai-sdk';
import { speak } from '@lyen/voice';

const ear = listener(openai.transcription('gpt-transcribe'));
const voice = speaker(elevenlabs.speech('eleven_flash_v2_5'), { voice: '21m00Tcm4TlvDq8ikWAM' });

const text = await ear.listen({ data: recording, media: 'audio/webm' }, signal);
const speech = speak((signal) => app.stream('chat', { prompt: text, thread: 't1' }, { signal }), {
  speaker: voice,
  thread: { memory, id: 't1' },
});
for await (const { data, media, text } of speech) await play(data);
```

The text is cut into sentences, and they stay in order. While one is played, the next two are made. It is an ordinary run, so its tools, guards, approval, limits and memory work as always. Only what the output guards let through is said. A guard without `live` holds the text back until the answer is complete, and the sound with it.

Tell the agent in its `instructions` that its answers are read out, so that it writes short sentences and no Markdown.

### When the person interrupts

Call `speech.stop()`, or leave the loop. That stops the sound, the model and the tools. The conversation then keeps what was asked, what the tools have done, and only what the person heard. Wait for `stop` before you start the next run in the same conversation.

- Each piece that the loop has taken counts as heard, so play one before you take the next. If your player gets them all at once, pass how many it has played: `speech.stop(3)`.
- A sentence counts as said once it has begun, because nobody knows which words are in which byte.
- Without `thread`, an answer that was already complete stays in the conversation as if all of it was heard.
- The run is over as `stopped`, and `speech.result` rejects with a `CutError` of `@lyen/core`.

### When the run waits for a person

`speech.result` rejects with a `SuspendedError`, as the result of every run does. Ask the person, and go on with a voice:

```ts
const next = speak((signal) => app.resume('chat', error.id, true, { signal }), {
  speaker: voice,
  thread: { memory, id: 't1', run: error.id },
});
```

`app.resume` is not a stream, so this answer is said once it is complete. A run that was lost in a crash goes on in the same way, without its voice.

### A message to the conversation

With `app.say`, the message joins the conversation whatever its runs do. Say what the run answers:

```ts
const { run } = await app.say('chat', { prompt: text, thread: 't1' });
const speech = speak((signal) => app.follow('chat', run, { signal }), { speaker: voice });
```

A stop then only ends the sound, because other people may follow the same conversation. The run goes on, and all of its answer is kept as if it was heard. To change that, wait for the run with `app.result`, and call `memory.threads.cut` with the texts of the pieces that were played.

`speak` takes any other `AsyncIterable<string>` too.

## A live call

Some models hear and speak themselves, which is faster and keeps the tone of a voice. `createCall` connects a person to one of them, and your agent stays in charge:

```ts
import { createCall, realtime } from '@lyen/voice';
import type { Model } from '@lyen/core';

const { agent, start } = createKit<{ voice: Model; db: Db }>();
const chat = agent({
  ...rest,
  needs: ['voice'],
  model: ({ deps }) => deps.voice,
  memory,
  tools: { orders },
});
const app = start({ agents: { chat }, context: ['voice'], deps: { db }, store, log });

const call = await createCall({
  live: realtime({ key, model: 'gpt-realtime-2.1', voice: 'marin' }),
  thread: { memory, id: 't1' },
  reply: ({ text, voice, signal }) =>
    app.stream('chat', { prompt: text, thread: 't1' }, { signal, context: { voice } }),
});

socket.on('message', (data) => call.send(data));
for await (const part of call) {
  if (part.type === 'sound') socket.send(part.data);
  if (part.type === 'interrupted') socket.send('clear');
}
```

Each thing the person says starts one run, in the same conversation as your written chats. The live model is only the model of that run. So tools get the typed `deps`, and guards, approval, hooks, limits, memory, usage and traces work as always. The model never acts or speaks without a run.

| Part          | What to do                                                                 |
| ------------- | -------------------------------------------------------------------------- |
| `said`        | The person said `text`. Show it, if you like                               |
| `sound`       | Send `data` to the player at once. `text` is what it says, about           |
| `interrupted` | The person talks. Stop the player, and throw away what it has not played   |
| `paused`      | `run` waits for a person, for example for approval of a tool. See below    |
| `failed`      | The run failed with `error`. The call goes on with the next thing they say |

Send everything the microphone hears, also silence, and use one that takes out the echo of the speaker, as browsers do. Otherwise the agent interrupts itself. Sound is `audio/pcm;rate=24000` both ways: samples of 16 bits in one channel. With `voiced`, `rate` is that of the microphone, and `media` of a `sound` has that of the speaker.

### With any model

`voiced` makes a live model of three ordinary ones, so that Gemini, Claude or a model on your own machine can hold a call. Only `live` changes:

```ts
import { createCall, voiced } from '@lyen/voice';
import { listener, router, speaker } from '@lyen/ai-sdk';

const live = voiced({
  model: router(google)('gemini-3.8-flash'),
  listener: listener(openai.transcription('gpt-transcribe')),
  speaker: speaker(elevenlabs.speech('eleven_flash_v2_5'), { voice, format: 'pcm' }),
});
```

It hears when the person talks, has that written down, and says each sentence while the next ones are written. All the rest of this page holds too, and some things are stricter: no word is heard before the guards have let its sentence through, and `usage` and `priced` count the text model, but not the listener and the speaker.

| Option      | By default | What it does                                                                                             |
| ----------- | ---------- | -------------------------------------------------------------------------------------------------------- |
| `pause`     | 600        | Milliseconds of silence after which the person is done. Less is faster, but cuts off those who think     |
| `threshold` | 0.01       | How loud speech is at least, from 0 to 1. It must also be three times as loud as the noise in the room   |
| `detect`    | loudness   | Your own check whether somebody talks, for 32 milliseconds of samples at a time, for example with Silero |
| `rate`      | 24,000     | Samples a second of the microphone                                                                       |

- **Slower than `realtime`:** an answer begins after the pause, the last words, the first sentence and its sound. A listener that takes sound while it comes, a small model and a speaker that streams make the most difference.
- **No tone of voice:** the model reads words. It does not hear laughter or doubt, and not which of two people talks.
- **Loudness is a simple measure:** music, a television or a second person count as speech. Use `detect` there.
- **Failures:** if the listener or the detector fails, the call ends, because the person would talk to nobody. If the model or the speaker fails, only the run does.

Choose `realtime` for quick answers that hear the tone, and `voiced` for the choice of models or strict guards.

### Interruptions

- While the agent speaks, any speech stops the sound, the model and the tools. The conversation keeps what was heard, and the model forgets the rest too.
- How much that is, is an estimate: the player is taken to play without gaps from the moment you get a piece, and the words to be spread evenly, with `voiced` only inside of each sentence. With a slow connection it can be a few words off.
- While the agent works in silence, a cough does not stop it. Words do. Something that must go on then, such as a payment, belongs in a run of its own, which a tool starts with `app.queue`.
- If a person pauses in a sentence, its parts are answered together.

### Approval, greetings and other runs

`call.run` starts a run that no one asked for aloud. Go on with a paused one, or let the agent speak first:

```ts
await call.run(
  ({ voice, signal }) => app.resume('chat', id, true, { signal, context: { voice } }),
  { run: id },
);
await call.run(({ voice, signal }) =>
  app.stream('chat', { prompt: 'Greet the caller.', thread: 't1' }, { signal, context: { voice } }),
);
```

A spoken "yes" is never taken for an approval by itself. It starts a new run, and the paused one still waits.

### Guards

- Input guards check the written words of the person. If one changes them, the model gets the changed text instead of the sound. The provider still gets all sound, so a guard cannot keep a secret from it. And what a person says while the agent answers can reach the model before a guard has seen it.
- Sound is given out only once its text has passed the output guards. If a guard changes an answer, the rest of its sound is held back, because it still has the old words. A guard with `live` lets the sound start early, but then text and sound fit together only roughly. Leave out `live` if a word must never be heard.

### When the connection is lost

The loop throws, and the run is stopped as if the person had interrupted it. A session of OpenAI also ends after 60 minutes. Start a new call with the same `thread`: the model gets the conversation from the memory, as text.

After a crash of your server, runs that were active can go on as all others, with `app.continue` in a new call, or with any other model as `voice`.

### Good to know

- Each answer waits for the words to be written down, which takes a moment. That is what lets guards and the memory see them.
- A live model gives no structured answers, sees no files, and has no `temperature`, `stop` or `seed`. Agents that other agents use as tools need a model for text.
- `usage` has the tokens that the model reports, also those of sound. Providers charge more for these than for text, so a single price per token is not exact. What writes the words down is not in it.
- Pass `person` to `realtime`, a hash of your id of the user, so that OpenAI can tell abuse by one person from the rest of your app.
- Use the key only on your server, and take the `thread` from your own session.
- For another model that hears and speaks itself, write a `Live`. It hears, says when a person talks, and answers only when it is asked.
