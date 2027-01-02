import type { Pptx } from '#src/reply';
import { read } from '#src/thread';
import type { ReadOptions } from '#src/thread';

/**
 * Reads a PowerPoint file (`.pptx`), slide by slide, so that a hit of
 * `createSearch` can name its slide as `page`. Each slide is Markdown with its
 * title, points, links, tables, the `alt` text of pictures, and the notes of
 * the speaker. Hidden slides are left out, and so are charts and SmartArt. It
 * works in a thread of its own, as `pdf` does, and never runs or fetches
 * anything. Rejects with a {@link FileError} if the file is damaged, needs a
 * password, takes too much or has no text.
 *
 * @param data - The bytes of the file. They are copied.
 * @param opts - When to give up.
 * @returns The title and the slides. A slide that is only a picture has an empty text.
 *
 * @example
 * ```ts
 * const { title, pages } = await pptx(await readFile("plan.pptx"));
 * await docs.add([{ id: "plan", pages, data: { title } }]);
 * ```
 */
export async function pptx(data: Uint8Array, opts: ReadOptions = {}): Promise<Pptx> {
  return read({ ...opts, kind: 'pptx', data });
}
