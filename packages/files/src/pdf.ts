import type { Pdf } from '#src/reply';
import { read } from '#src/thread';
import type { ReadOptions } from '#src/thread';

/** How to read a {@link pdf}. */
export type PdfOptions = ReadOptions & {
  /** Opens a file that is locked. */
  readonly password?: string;
};

/**
 * Reads the text of a PDF, page by page, so that a hit of `createSearch` can
 * name its page. It works in a thread of its own, which is ended when it takes
 * too long or too much memory, or `signal` aborts. It never runs or fetches
 * anything. Text comes in the order of the file, except that columns which are
 * drawn line by line are put one after the other. The cells of a table have a
 * tab between them. Rejects with a {@link FileError} if the file is damaged or
 * locked, takes too much, or has no text on any page, as a scan.
 *
 * @param data - The bytes of the file. They are copied.
 * @param opts - A password, and when to give up.
 * @returns The title and the pages. A page that is only a picture has an empty text.
 *
 * @example
 * ```ts
 * const { title, pages } = await pdf(await readFile("report.pdf"));
 * await docs.add([{ id: "report", pages, data: { title } }]);
 * ```
 */
export async function pdf(data: Uint8Array, opts: PdfOptions = {}): Promise<Pdf> {
  return read({ ...opts, kind: 'pdf', data });
}
