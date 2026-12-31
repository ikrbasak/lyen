import type { Reason } from '#src/error';

/** A page of a {@link Pdf}. */
export type Page = {
  /** Its number, from 1. Printed numbers can differ. */
  readonly page: number;
  /** Its text, which is empty for a scanned page. */
  readonly text: string;
};

/** The text of a PDF. */
export type Pdf = {
  /** What the file calls itself, or an empty text. */
  readonly title: string;
  /** Every page in order. */
  readonly pages: readonly Page[];
};

/** What the thread gets. */
export type Order = { readonly data: Uint8Array; readonly password: string | undefined };

/** What the thread sends back, once. */
export type Reply = Pdf | { readonly reason: Reason; readonly message: string };
