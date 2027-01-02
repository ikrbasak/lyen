import type { Event, Model, ModelPart, ModelRequest } from '@lyen/core';
import { begin, heardof, note, pour } from '#src/call/take';
import type { Sip, Take } from '#src/call/take';
import type { LiveSession } from '#src/live';

/** Gives the sound of a run only if the agent lets its text through. */
export type Mouth = {
  /** What the agent of the run has to use. */
  readonly model: Model;
  /** Takes what the agent writes. */
  readonly pass: (event: Event) => void;
  /** Takes the answer of an agent that does not stream. */
  readonly whole: (text: string) => void;
  /** Gives what has waited. */
  readonly flush: () => void;
  /** What the person has heard until now. */
  readonly heard: () => string;
};

export type MouthOptions = {
  readonly id: string;
  readonly session: LiveSession;
  /** Whether sound may be given now. */
  readonly open: () => boolean;
  readonly give: (sip: Sip) => void;
};

/**
 * Makes the model for one run.
 *
 * @param opts - The session, and who gets the sound.
 * @returns The model, and the way to its sound.
 */
export function createMouth(opts: MouthOptions): Mouth {
  const { id, session, open, give } = opts;
  const takes: Take[] = [];
  const now: { message?: string; take?: Take | undefined } = {};

  function release(take: Take): void {
    while (open()) {
      const sip = pour(take);
      if (!sip) {
        return;
      }
      give(sip);
    }
  }
  function advance(take: Take, text: string): void {
    if (take.text.startsWith(text, take.passed)) {
      take.passed += text.length;
      release(take);
    } else {
      // A guard has changed it, and the sound still says the old words.
      take.waiting = [];
      now.take = undefined;
    }
  }
  async function* stream(req: ModelRequest): AsyncGenerator<ModelPart> {
    const take = begin();
    takes.push(take);
    for await (const part of session.answer(req)) {
      note(take, part);
      release(take);
      if (part.type !== 'sound') {
        yield part;
      }
    }
  }

  const mouth: Mouth = {
    model: { id, stream },
    pass: (event) => {
      if (event.type !== 'text' || event.path.length !== 1) {
        return;
      }
      const { message, text } = event;
      if (message !== now.message) {
        now.message = message;
        // One answer can have several messages.
        const same = now.take?.text.startsWith(text, now.take.passed) === true;
        const fresh = takes.findLast((take) => take.passed === 0 && take.text.startsWith(text));
        now.take = fresh ?? (same ? now.take : undefined);
      }
      if (now.take) {
        advance(now.take, text);
      }
    },
    whole: (text) => {
      const take = takes.findLast((one) => one.text === text);
      if (take) {
        advance(take, text);
      }
    },
    flush: () => {
      for (const take of takes) {
        release(take);
      }
    },
    heard: () => takes.map((take) => heardof(take)).join(''),
  };
  return mouth;
}
