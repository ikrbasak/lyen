import type { Model, ModelPart, ModelRequest, Speaker } from '@lyen/core';
import { ahead } from '#src/ahead';
import type { LivePart } from '#src/live';
import { aborted, queue } from '#src/queue';
import { sentences } from '#src/sentences';

const cfg = { bytes: 2, second: 1000, rate: 24_000 } as const;

// How many samples a second has.
function rateof(media: string): number {
  const found = /^audio\/pcm(?:\s*;\s*rate=(?<rate>\d+))?\s*$/iu.exec(media);
  if (!found) {
    throw new Error(
      `A call needs raw sound, and the speaker gives ${media}. Set its format to \`pcm\``,
    );
  }
  return Number(found.groups?.rate ?? cfg.rate);
}

/** What makes an answer that can be heard. */
export type Parts = { readonly model: Model; readonly speaker: Speaker };

async function* give(req: ModelRequest, { model, speaker }: Parts): AsyncGenerator<LivePart> {
  const halt = new AbortController();
  const signal = AbortSignal.any([req.signal, halt.signal]);
  const over = aborted(signal);
  const out = queue<LivePart>(over);
  // `undefined` ends a sentence.
  const texts = queue<string | undefined>(over);

  async function write(): Promise<readonly ModelPart[]> {
    const last: ModelPart[] = [];
    let block = '';
    for await (const part of model.stream({ ...req, signal })) {
      if (part.type === 'finish') {
        last.push(part);
      } else {
        out.push(part);
      }
      if (part.type === 'text') {
        const { block: own = '' } = part;
        if (own !== block) {
          texts.push(undefined);
        }
        block = own;
        texts.push(part.text);
      } else if (part.type === 'call') {
        texts.push(undefined);
      }
    }
    texts.end();
    return last;
  }
  async function say(): Promise<void> {
    let rest = Buffer.alloc(0);
    for await (const { data, media, text } of ahead(sentences(texts.items), { speaker, signal })) {
      const rate = rateof(media);
      // Players need whole samples, and a piece can end in the middle of one.
      const all = Buffer.concat(text === '' ? [rest, data] : [data]);
      const size = all.length - (all.length % cfg.bytes);
      rest = all.subarray(size);
      const ms = (size / cfg.bytes / rate) * cfg.second;
      out.push({ type: 'sound', data: all.subarray(0, size), media, ms, text });
    }
  }
  async function work(): Promise<void> {
    try {
      const [last] = await Promise.all([write(), say()]);
      for (const part of last) {
        out.push(part);
      }
      out.end();
    } catch (error) {
      out.end(error);
    }
  }

  void work();
  try {
    yield* out.items;
  } finally {
    halt.abort();
  }
}

/**
 * Asks a text model, and turns what it writes into sound, sentence by sentence.
 *
 * @param req - What to ask.
 * @param parts - Who writes, and who speaks.
 * @returns What the model gives, at once, and the sound as it is made. The end comes last.
 */
export function answer(req: ModelRequest, parts: Parts): AsyncIterable<LivePart> {
  if (req.format) {
    throw new Error('A model in a call cannot give structured answers');
  }
  return give(req, parts);
}
