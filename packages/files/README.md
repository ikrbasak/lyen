# @lyen/files

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Turn HTML, PDF, Word, PowerPoint and Excel files into text that an agent can search.

```sh
pnpm add @lyen/files
```

```ts
import { docx, html, pdf, xlsx } from '@lyen/files';
import { createSearch } from '@lyen/rag';

const docs = createSearch({ embedder, vectors, keywords, split: { markdown: true } });

const page = html(await readFile('guide.html', 'utf8'));
await docs.add([{ id: 'guide', text: page.text, data: { title: page.title } }]);

const { title, pages } = await pdf(await readFile('report.pdf'));
await docs.add([{ id: 'report', pages, data: { title } }]);

const contract = await docx(await readFile('contract.docx'));
await docs.add([{ id: 'contract', text: contract.text, data: { title: contract.title } }]);

const prices = await xlsx(await readFile('prices.xlsx'));
await docs.add([{ id: 'prices', pages: prices.pages, data: { title: prices.title } }]);

const [hit] = await docs.find('AB-1234'); // hit.page is the page of the PDF
```

## HTML

`html` gives Markdown with the headings, lists, links, tables, quotes and code of a page, so that `split` can cut it at the headings. It leaves out scripts, styles, navigation, form controls and what is hidden, and keeps the `alt` text of pictures.

- It does not run scripts, so a page that builds itself in the browser has little text. Save it from a browser first.
- It does not find the main part of a page. Footers and side columns stay.
- Relative links stay relative.

## PDF

`pdf` gives the text of each page. It takes a `password`, a `signal`, a `timeout`, which is one minute by default, and the `memory` it may use, which is 512 MB by default. It works in a thread, so your app stays free while a large file is read.

- Text comes in the order of the file. Columns that are drawn line by line are put one after the other, and the cells of a table have a tab between them. Both are worked out from the gaps in the text, so an unusual layout can still be mixed up. Headings are plain text.
- A page that is only a picture has an empty text. If all of them are, that is an error, so that a scan is not missed. Read it with OCR.
- Some Chinese, Japanese and Korean files need character maps, and have no text without them. They are large, so they are not part of this package: run `pnpm add pdfjs-dist`, and they are used.
- If you bundle your app, keep `@lyen/files` out of the bundle, because it starts its thread from a file.

## Word, PowerPoint and Excel

| Reader | Gives                                                    |
| ------ | -------------------------------------------------------- |
| `docx` | `title` and `text`                                       |
| `pptx` | `title` and `pages`, where each `page` is a slide        |
| `xlsx` | `title` and `pages`, where each is a sheet with a `name` |

All of them give Markdown, and take a `signal`, a `timeout` and a `memory` as `pdf` does. They work in a thread too, so the note about bundling is also for them.

- **Word:** headings come from the styles, in any language of Word. A text that is only large and bold is no heading. Lists, tables, links, footnotes and the `alt` text of pictures stay. Deleted and hidden text, comments, headers, footers and the list of contents do not.
- **PowerPoint:** each slide has its title, points, tables and the notes of the speaker. Charts and SmartArt have no text.
- **Excel:** an empty row ends a table, and its first row has the names of the columns. Days are `2026-12-31`, whatever their format is, and other numbers have no currency or fixed number of digits. A formula gives the result that was saved, so a file that no program has calculated yet has none.
- **Hidden:** hidden slides and sheets are left out. Hidden rows and columns are not, because filters hide them too. Do not rely on hiding to keep something from an agent.
- **Old and locked files:** `.doc`, `.ppt` and `.xls` from before 2007 are `damaged`, and files with a password are `locked`. Save them anew.

`split` with `markdown` repeats the names of the columns in each piece of a long table.

## Files that you do not trust

All of them read any bytes without running, fetching or opening anything in them. A file that cannot be read throws a `FileError`, and its `reason` says why:

| Reason    | What happened                                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `damaged` | It is not a file of this kind, or it is broken                                                                                                                                    |
| `locked`  | It needs a password, or another one                                                                                                                                               |
| `empty`   | It has no text, as a scan                                                                                                                                                         |
| `limit`   | HTML of more than 10 million characters or 500 tags inside each other, or another file that takes too long or too much memory, or an Office file that unpacks to more than 200 MB |

A small file can unpack to gigabytes, which is what `memory` stops. It counts for each file, so also limit how many you read at the same time. What a file says can try to mislead an agent. The `injection` guard of `@lyen/core` checks what tools return.
