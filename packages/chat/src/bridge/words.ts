import type { FileBlock, TextBlock } from '@lyen/core';
import type { Desk } from '#src/bridge/desk';
import { patient } from '#src/bridge/hand';
import { PlatformError } from '#src/error';
import { pictureof } from '#src/picture';
import type { Attachment, Incoming } from '#src/platform';

const cfg = { name: 80 } as const;

// What a platform says that does not know the kind of a picture.
const picture = 'image/*';

/** What a person said, as the app takes it. */
export type Said = {
  readonly prompt: string | readonly (TextBlock | FileBlock)[];
  readonly author?: { readonly id: string; readonly name?: string };
};

// A name on one line, and not so long that it hides the rest.
function tidy(name: string): string {
  return name
    .replaceAll(/[\p{C}\p{Z}]+/gu, ' ')
    .trim()
    .slice(0, cfg.name)
    .toWellFormed();
}

// Tells the model of a file that it does not get. The name is data, so it is written as JSON.
function without({ name, media }: Attachment, why: string): TextBlock {
  const file = { name: tidy(name), media: tidy(media), why };
  return { type: 'text', text: JSON.stringify({ 'file left out': file }) };
}

async function fetched(desk: Desk, file: Attachment, signal: AbortSignal): Promise<FileBlock> {
  const { load } = desk.platform;
  if (!load) {
    throw new PlatformError('refused', 'this platform has no files');
  }
  const { max } = desk.files;
  const bytes = await patient(async () => load(file, { max, signal }), signal);
  const media = file.media === picture ? pictureof(bytes) : file.media;
  if (media === undefined || !desk.files.types.includes(media)) {
    throw new PlatformError('refused', 'not a picture that can be read');
  }
  return {
    type: 'file',
    data: Buffer.from(bytes).toString('base64'),
    media,
    name: tidy(file.name),
  };
}

async function blocks(
  desk: Desk,
  files: readonly Attachment[],
  signal: AbortSignal,
): Promise<readonly (TextBlock | FileBlock)[]> {
  const { max, count, types } = desk.files;
  const res: (TextBlock | FileBlock)[] = [];
  for (const [at, file] of files.entries()) {
    if (at >= count) {
      res.push(without(file, 'too many files'));
    } else if (file.media !== picture && !types.includes(file.media)) {
      res.push(without(file, 'a type that cannot be read'));
    } else if (file.size > max) {
      res.push(without(file, 'too large'));
    } else {
      try {
        res.push(await fetched(desk, file, signal));
      } catch (error) {
        signal.throwIfAborted();
        desk.log.warn({ err: error }, 'A file could not be loaded');
        res.push(without(file, 'could not be loaded'));
      }
    }
  }
  return res;
}

async function nameof(
  { platform, log }: Desk,
  { id, name }: Incoming['author'],
  signal: AbortSignal,
): Promise<string> {
  if (name !== undefined || !platform.name) {
    return name ?? '';
  }
  try {
    return (await platform.name(id, { signal })) ?? '';
  } catch (error) {
    signal.throwIfAborted();
    log.warn({ err: error }, 'The name of a person is not known');
    return '';
  }
}

// Reads what a message says. In a group, the model also learns who wrote it.
export async function words(desk: Desk, message: Incoming, signal: AbortSignal): Promise<Said> {
  const files = await blocks(desk, message.files, signal);
  const first: readonly TextBlock[] =
    message.text === '' ? [] : [{ type: 'text', text: message.text }];
  const prompt = files.length > 0 ? [...first, ...files] : message.text;
  if (message.direct) {
    return { prompt };
  }
  const name = tidy(await nameof(desk, message.author, signal));
  return { prompt, author: { id: message.author.id, ...(name !== '' && { name }) } };
}
