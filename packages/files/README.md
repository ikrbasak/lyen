# @lyen/files

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

Turn HTML and PDF files into text that an agent can search.

```sh
pnpm add @lyen/files
```

```ts
import { html, pdf } from '@lyen/files';
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, keywords, split: { markdown: true } });

const page = html(await readFile('guide.html', 'utf8'));
await docs.add([{ id: 'guide', text: page.text, data: { title: page.title } }]);

const { title, pages } = await pdf(await readFile('report.pdf'));
await docs.add([{ id: 'report', pages, data: { title } }]);

const [hit] = await docs.find('AB-1234'); // hit.page is the page of the PDF
```

## HTML

`html` gives Markdown with the headings, lists, links, tables, quotes and code of a page, so that `split` can cut it at the headings. It leaves out scripts, styles, navigation, form controls and what is hidden, and keeps the `alt` text of pictures.

- It does not run scripts, so a page that builds itself in the browser has little text. Save it from a browser first.
- It does not find the main part of a page. Footers and side columns stay.
- Relative links stay relative.

## PDF

`pdf` gives the text of each page. It takes a `password`, a `signal` and a `timeout`, which is one minute by default. It works in a thread, so your app stays free while a large file is read.

- Text comes in the order of the file. Columns and tables can be mixed up, and headings are plain text.
- A page that is only a picture has an empty text. If all of them are, that is an error, so that a scan is not missed. Read it with OCR.
- Some Chinese, Japanese and Korean files need character maps that are not part of this package, and give no text or a wrong one.
- If you bundle your app, keep `@lyen/files` out of the bundle, because it starts its thread from a file.

## Files that you do not trust

Both read any bytes without running, fetching or opening anything in them. A file that cannot be read throws a `FileError`, and its `reason` says why:

| Reason    | What happened                                                                        |
| --------- | ------------------------------------------------------------------------------------ |
| `damaged` | It is not a PDF, or it is broken                                                     |
| `locked`  | It needs a password, or another one                                                  |
| `empty`   | It has no text, as a scan                                                            |
| `limit`   | HTML of more than 10 million characters or 500 tags inside each other, or a slow PDF |

A small PDF can unpack to more than a gigabyte of memory before the timeout ends it, so limit the memory of a process that reads files of strangers. What a file says can try to mislead an agent. The `injection` guard of `@lyen/core` checks what tools return.
