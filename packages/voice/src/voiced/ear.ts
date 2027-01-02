import type { Listener } from '@lyen/core';
import type { LiveEvent } from '#src/live';
import { aborted, queue } from '#src/queue';
import type { Queue } from '#src/queue';

const cfg = {
  /** Milliseconds in a frame. Common detectors want 512 samples at 16,000 a second. */
  frame: 32,
  /** Shorter sounds are clicks. */
  least: 96,
  /** What is kept from before, so that the beginning of a word is not lost. */
  before: 320,
  /** After this, a part is written down even if nobody pauses. */
  most: 60_000,
  second: 1000,
  bytes: 2,
} as const;

/** Whether somebody talks in a piece of sound. */
export type Detect = (frame: Int16Array) => boolean | Promise<boolean>;

export type EarOptions = {
  readonly listener: Listener;
  readonly detect: Detect;
  readonly rate: number;
  /** Milliseconds of silence that end what somebody says. */
  readonly pause: number;
  readonly signal: AbortSignal;
  readonly on: (event: LiveEvent) => void;
};

type Turn = { readonly pieces: Queue<Uint8Array>; length: number; quiet: number };

// Cuts sound into frames of the same size.
function frames(size: number, give: (frame: Int16Array) => void): (data: Uint8Array) => void {
  const now = { rest: Buffer.alloc(0) };
  return (data) => {
    const all = Buffer.concat([now.rest, data]);
    let at = 0;
    for (; at + size <= all.length; at += size) {
      // A copy, because samples must begin at an even place in memory.
      const { buffer } = new Uint8Array(all.subarray(at, at + size));
      give(new Int16Array(buffer));
    }
    now.rest = Buffer.from(all.subarray(at));
  };
}

/**
 * Hears when somebody talks, and has it written down while they do.
 *
 * @param opts - Who writes it down, and who gets it.
 * @returns A function that takes the sound.
 */
export function createEar(opts: EarOptions): (data: Uint8Array) => void {
  const { listener, detect, rate, pause, signal, on } = opts;
  const over = aborted(signal);
  const sound = queue<Int16Array>(over);
  const before: Uint8Array[] = [];
  const now: { turn?: Turn | undefined; loud: number; last: Promise<void> } = {
    loud: 0,
    last: Promise.resolve(),
  };

  function tell(event: LiveEvent): void {
    if (!signal.aborted) {
      on(event);
    }
  }
  // Each one is written down in its own time, but told in order.
  async function write(pieces: Queue<Uint8Array>, last: Promise<void>): Promise<void> {
    try {
      const media = `audio/pcm;rate=${rate}`;
      const text = await listener.listen({ data: pieces.items, media }, signal);
      await last;
      tell({ type: 'said', text: text.trim() });
    } catch (error) {
      tell({ type: 'closed', error });
    }
  }
  function begin(): void {
    const pieces = queue<Uint8Array>(over);
    for (const piece of before.splice(0)) {
      pieces.push(piece);
    }
    now.turn = { pieces, length: 0, quiet: 0 };
    tell({ type: 'speech' });
    now.last = write(pieces, now.last);
  }
  function go(turn: Turn, piece: Uint8Array, loud: boolean): void {
    turn.pieces.push(piece);
    turn.length += cfg.frame;
    turn.quiet = loud ? 0 : turn.quiet + cfg.frame;
    if (turn.quiet >= pause || turn.length >= cfg.most) {
      turn.pieces.end();
      now.turn = undefined;
      now.loud = 0;
    }
  }
  function take(frame: Int16Array, loud: boolean): void {
    const piece = new Uint8Array(frame.buffer);
    if (now.turn) {
      go(now.turn, piece, loud);
      return;
    }
    before.push(piece);
    now.loud = loud ? now.loud + cfg.frame : 0;
    if (now.loud >= cfg.least) {
      begin();
    } else if (before.length > cfg.before / cfg.frame) {
      before.shift();
    }
  }
  async function hear(): Promise<void> {
    try {
      for await (const frame of sound.items) {
        take(frame, await detect(frame));
      }
    } catch (error) {
      tell({ type: 'closed', error });
    }
  }

  void hear();
  return frames(Math.round((rate * cfg.frame) / cfg.second) * cfg.bytes, sound.push);
}
