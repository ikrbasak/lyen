import { describe, expectTypeOf, test } from 'vitest';
import { html, pdf } from '#src/index';
import type { FileError, Html, Page, Pdf, Reason } from '#src/index';

declare const bytes: Buffer;

describe('the types of files', () => {
  test('a page of the web is read at once, and a PDF page by page', () => {
    expectTypeOf(html('')).toEqualTypeOf<Html>();
    expectTypeOf(pdf(bytes)).resolves.toEqualTypeOf<Pdf>();
    expectTypeOf<Pdf['pages'][number]>().toEqualTypeOf<Page>();
    expectTypeOf<FileError['reason']>().toEqualTypeOf<Reason>();
    expectTypeOf<Reason>().toEqualTypeOf<'damaged' | 'locked' | 'empty' | 'limit'>();
  });

  test('each takes only its own kind', () => {
    // @ts-expect-error HTML is text
    expectTypeOf(html(bytes)).not.toBeAny();
    // @ts-expect-error a PDF is bytes, not a path
    expectTypeOf(pdf('report.pdf')).not.toBeAny();
    // @ts-expect-error a page number is not an option
    expectTypeOf(pdf(bytes, { page: 1 })).not.toBeAny();
  });
});
