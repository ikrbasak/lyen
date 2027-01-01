// The types of `unpdf` only compile with `skipLibCheck` and those of a browser,
// so the part that is used is described here and checked when it loads.

/** A run of text on a page. */
export type Item = Readonly<Record<'x' | 'y' | 'width' | 'fontSize', number>> & {
  readonly str: string;
  readonly hasEOL: boolean;
};

type Opened = { readonly numPages: number };

type Unpdf = {
  getDocumentProxy(data: Uint8Array, opts: Readonly<Record<string, unknown>>): Promise<Opened>;
  getMeta(from: Opened): Promise<{ readonly info: { readonly Title?: string } }>;
  extractTextItems(
    from: Opened,
    opts: { readonly pages: readonly number[] },
  ): Promise<{ readonly items: readonly (readonly Item[])[] }>;
};

function isunpdf(value: unknown): value is Unpdf {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getDocumentProxy' in value &&
    'getMeta' in value &&
    'extractTextItems' in value
  );
}

export async function load(name: string): Promise<Unpdf> {
  const kit: unknown = await import(name);
  if (!isunpdf(kit)) {
    throw new Error('This version of `unpdf` does not fit');
  }
  return kit;
}
