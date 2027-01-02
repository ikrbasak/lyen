import type { Docx } from '#src/reply';
import { read } from '#src/thread';
import type { ReadOptions } from '#src/thread';

/**
 * Turns a Word file (`.docx`) into Markdown for `split` or `createSearch` with
 * `markdown`. Headings, lists, links, tables, footnotes and the `alt` text of
 * pictures stay. Deleted and hidden text, comments, the list of contents, and
 * what is printed on every page do not. It works in a thread of its own, as
 * `pdf` does, and never runs or fetches anything. Rejects with a
 * {@link FileError} if the file is damaged, needs a password, takes too much or
 * has no text. A `.doc` file from before 2007 is `damaged`.
 *
 * @param data - The bytes of the file. They are copied.
 * @param opts - When to give up.
 * @returns The title and the text.
 *
 * @example
 * ```ts
 * const { title, text } = await docx(await readFile("contract.docx"));
 * await docs.add([{ id: "contract", text, data: { title } }]);
 * ```
 */
export async function docx(data: Uint8Array, opts: ReadOptions = {}): Promise<Docx> {
  const { title, pages } = await read({ ...opts, kind: 'docx', data });
  return { title, text: pages.map(({ text }) => text).join('\n\n') };
}
