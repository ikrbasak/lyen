import type { createSearch } from '@lyen/rag';
import { describe, expectTypeOf, test } from 'vitest';
import { docx, html, pdf, pptx, xlsx } from '#src/index';
import type { Docx, FileError, Html, Page, Pdf, Pptx, Reason, Sheet, Xlsx } from '#src/index';

declare const bytes: Buffer;
declare const docs: ReturnType<typeof createSearch>;

describe('the types of files', () => {
  test('a page of the web is read at once, and a PDF page by page', () => {
    expectTypeOf(html('')).toEqualTypeOf<Html>();
    expectTypeOf(pdf(bytes)).resolves.toEqualTypeOf<Pdf>();
    expectTypeOf<Pdf['pages'][number]>().toEqualTypeOf<Page>();
    expectTypeOf<FileError['reason']>().toEqualTypeOf<Reason>();
    expectTypeOf<Reason>().toEqualTypeOf<'damaged' | 'locked' | 'empty' | 'limit'>();
  });

  test('office files give a text, slides, or sheets with names', () => {
    expectTypeOf(docx(bytes, { timeout: 1 })).resolves.toEqualTypeOf<Docx>();
    expectTypeOf(pptx(bytes, { memory: 1 })).resolves.toEqualTypeOf<Pptx>();
    expectTypeOf(xlsx(bytes)).resolves.toEqualTypeOf<Xlsx>();
    expectTypeOf<Xlsx['pages'][number]>().toEqualTypeOf<Sheet>();
    expectTypeOf<Sheet['name']>().toEqualTypeOf<string>();
  });

  test('a search takes the slides and the sheets as they are', () => {
    expectTypeOf(async (...args: Parameters<typeof docs.add>) =>
      docs.add(...args),
    ).toBeCallableWith([
      { id: 'a', pages: [] satisfies Pptx['pages'] },
      { id: 'b', pages: [{ page: 1, name: 'A', text: 'b' } satisfies Sheet] },
    ]);
  });

  test('each takes only its own kind', () => {
    // @ts-expect-error HTML is text
    expectTypeOf(html(bytes)).not.toBeAny();
    // @ts-expect-error a PDF is bytes, not a path
    expectTypeOf(pdf('report.pdf')).not.toBeAny();
    // @ts-expect-error a page number is not an option
    expectTypeOf(pdf(bytes, { page: 1 })).not.toBeAny();
    // @ts-expect-error a Word file cannot be opened with a password
    expectTypeOf(docx(bytes, { password: 'open' })).not.toBeAny();
  });
});
