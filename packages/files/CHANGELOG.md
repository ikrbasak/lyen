# @lyen/files

## 0.3.0-alpha.1

No changes in this release.

## 0.3.0-alpha.0

### Minor Changes

- [#14](https://github.com/ikrbasak/lyen/pull/14) [`687c3c6`](https://github.com/ikrbasak/lyen/commit/687c3c6894f0c0bcd832a7f0b985a24c1980016957659a3eaba1683c00c4531e) - `docx`, `pptx` and `xlsx` turn Word, PowerPoint and Excel files into Markdown, with their headings, lists, tables, notes, slides and sheets. Like `pdf`, they work in a thread with a limit on time and memory.

## 0.2.0

### Minor Changes

- [#11](https://github.com/ikrbasak/lyen/pull/11) [`4778cf2`](https://github.com/ikrbasak/lyen/commit/4778cf2b44c1e5eda9d7ae30749049a34e984bcfd789fe97083200a89a57391c) - `pdf` stops a file that unpacks to more `memory` than it may use. It reads columns one after the other, keeps the cells of a table apart, and reads Chinese, Japanese and Korean files if `pdfjs-dist` is installed.

## 0.1.0

### Minor Changes

- [`3c98fd8`](https://github.com/ikrbasak/lyen/commit/3c98fd8868464f0a7f3245a9d211f321054e44113913192f4fe6bd1e324e9cff) - First release: turn HTML into Markdown and a PDF into text by page, ready for `@lyen/rag`. Nothing in a file is run or fetched, a PDF is read in a thread of its own, and a file that is damaged, locked, scanned or too large gives a clear error.

## 0.1.0-beta.0

### Minor Changes

- [`3c98fd8`](https://github.com/ikrbasak/lyen/commit/3c98fd8868464f0a7f3245a9d211f321054e44113913192f4fe6bd1e324e9cff) - First release: turn HTML into Markdown and a PDF into text by page, ready for `@lyen/rag`. Nothing in a file is run or fetched, a PDF is read in a thread of its own, and a file that is damaged, locked, scanned or too large gives a clear error.

## 0.1.0-alpha.3

No changes in this release.

## 0.1.0-alpha.2

No changes in this release.

## 0.1.0-alpha.1

No changes in this release.

## 0.1.0-alpha.0

### Minor Changes

- [`3c98fd8`](https://github.com/ikrbasak/lyen/commit/3c98fd8868464f0a7f3245a9d211f321054e44113913192f4fe6bd1e324e9cff) - First release: turn HTML into Markdown and a PDF into text by page, ready for `@lyen/rag`. Nothing in a file is run or fetched, a PDF is read in a thread of its own, and a file that is damaged, locked, scanned or too large gives a clear error.
