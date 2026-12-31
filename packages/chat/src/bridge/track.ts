import type { Heard, Message } from '@lyen/core';
import { isdata } from '#src/data';

type Pausing = Extract<Heard, { readonly type: 'paused' }>;

/** What a conversation told of one run. */
export type Track = {
  readonly run: string;
  /** What the agent wrote, by message and in order. */
  readonly texts: Map<string, string>;
  /** The ids of what people said to it. */
  readonly ids: Set<string>;
  /** Set while it waits. */
  paused?: Pausing | undefined;
  /** Set once it is over. `error` says why, if it failed. */
  ended?: { readonly error: string | undefined };
};

function textof({ content }: Extract<Message, { readonly role: 'assistant' }>): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

// Texts of a run that are not empty, which is all that people see of it.
export function textsof({ texts }: Track): readonly string[] {
  return [...texts.values()].filter((text) => text.trim() !== '');
}

function begin(tracks: Map<string, Track>, run: string): Track {
  const track = tracks.get(run) ?? { run, texts: new Map(), ids: new Set() };
  tracks.set(run, track);
  return track;
}

/**
 * Adds something that was heard to what is known of its run.
 *
 * @param tracks - By the id of the run.
 * @param heard - The next thing that `app.listen` told.
 * @returns What is known of the run now.
 */
export function note(tracks: Map<string, Track>, heard: Heard): Track {
  const track = begin(tracks, heard.run);
  // Whatever else happens shows that it went on.
  track.paused = heard.type === 'paused' ? heard : undefined;
  if (heard.type === 'ended') {
    track.ended = { error: heard.error };
  } else if (heard.type === 'message') {
    const { message } = heard;
    if (message.role === 'user' && message.id !== undefined) {
      track.ids.add(message.id);
    } else if (message.role === 'assistant') {
      track.texts.set(`whole/${track.texts.size}`, textof(message));
    }
  } else if (heard.type === 'text' && heard.path.length === 1) {
    track.texts.set(heard.message, (track.texts.get(heard.message) ?? '') + heard.text);
  }
  return track;
}

// Whether a person has to answer. A run can also sleep, or wait for something else.
export function asks({ question }: Pausing): boolean {
  return !isdata(question) || (question.type !== 'sleep' && question.type !== 'wait');
}
