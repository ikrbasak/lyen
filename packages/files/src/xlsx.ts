import type { Xlsx } from '#src/reply';
import { read } from '#src/thread';
import type { ReadOptions } from '#src/thread';

/**
 * Reads an Excel file (`.xlsx`), sheet by sheet, so that a hit of
 * `createSearch` can name its sheet as `page`. Each sheet is Markdown with its
 * name and its tables, which end at an empty row. Days and times are written as
 * `2026-12-31 14:30`, parts as `7%`, and other numbers without their format.
 * Formulas give the result that was saved. Hidden sheets are left out, but not
 * hidden rows and columns. It works in a thread of its own, as `pdf` does, and
 * never runs or fetches anything. Rejects with a {@link FileError} if the file
 * is damaged, needs a password, takes too much or has no text.
 *
 * @param data - The bytes of the file. They are copied.
 * @param opts - When to give up.
 * @returns The title and the sheets. An empty sheet has an empty text.
 *
 * @example
 * ```ts
 * const { pages } = await xlsx(await readFile("prices.xlsx"));
 * await docs.add([{ id: "prices", pages, data: { kind: "prices" } }]);
 * ```
 */
export async function xlsx(data: Uint8Array, opts: ReadOptions = {}): Promise<Xlsx> {
  const { title, pages } = await read({ ...opts, kind: 'xlsx', data });
  return { title, pages: pages.map(({ page, name = '', text }) => ({ page, name, text })) };
}
