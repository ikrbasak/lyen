# @lyen/voice

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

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
const voice = speaker(elevenlabs.speech('eleven_flash_v2_5'), { voice: 'Rachel' });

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
