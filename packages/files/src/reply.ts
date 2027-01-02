import type { Reason } from '#src/error';

/** A page of a {@link Pdf}, or a slide of a {@link Pptx}. */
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

/** The text of a Word file. */
export type Docx = {
  /** What the file calls itself, or an empty text. */
  readonly title: string;
  /** Markdown with its headings, lists, links, tables and notes. */
  readonly text: string;
};

/** The text of a PowerPoint file. */
export type Pptx = {
  /** What the file calls itself, or an empty text. */
  readonly title: string;
  /** Every slide that is shown, in order, as Markdown. */
  readonly pages: readonly Page[];
};

/** A sheet of an {@link Xlsx}. */
export type Sheet = Page & {
  /** What its tab says. */
  readonly name: string;
};

/** The text of an Excel file. */
export type Xlsx = {
  /** What the file calls itself, or an empty text. */
  readonly title: string;
  /** Every sheet that is shown, in order, as Markdown. */
  readonly pages: readonly Sheet[];
};

/** The files that are read in a thread. */
export type Kind = 'pdf' | 'docx' | 'pptx' | 'xlsx';

/** What the thread gets. */
export type Order = {
  readonly kind: Kind;
  readonly data: Uint8Array;
  readonly password: string | undefined;
};

/** What every kind of file is for the thread. A Word file is one page. */
export type Found = {
  readonly title: string;
  readonly pages: readonly (Page & { readonly name?: string })[];
};

/** What the thread sends back, once. */
export type Reply = Found | { readonly reason: Reason; readonly message: string };
