---
name: lyen-docs
description: How the documentation site of Lyen is written, generated, checked and published. Use when adding or changing a guide, an example, a README of a package or TSDoc that the site shows, when a public API changes and the guides must follow, when the build of `site/` fails on a snippet or a link, when the search does not find a page, and when previews or the deployment to GitHub Pages are in question.
---

# Documentation

The pages in `site/src/content/docs` are generated and ignored by Git. Never edit them. Change what they come from:

| Page         | Comes from                                                        | Script         |
| ------------ | ----------------------------------------------------------------- | -------------- |
| Guides       | `site/guides/**/*.md`, with sections of package READMEs           | `guides.ts`    |
| Examples     | `examples/*/README.md` and the files in its `src`                 | `examples.ts`  |
| Reference    | The types and TSDoc in `packages/*/dist`, so build packages first | `reference.ts` |
| Types, hover | The compiler, for each block of code                              | `snippets.ts`  |

## What to change with what

| Changed                            | Look at                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| Public API                         | TSDoc, the README of the package, guides that use it, examples, a changeset      |
| A new package                      | `sections.ts`, `scripts/reference.ts`, the page about packages                   |
| A page that moved or was removed   | `redirects`, links to it, the sidebar                                            |
| A page that nobody should find yet | The footer, `llms.txt`, and the filter of `sitemap` in `astro.config.ts`         |
| Something for every page           | `src/components/Head.astro`. The brand page has its own head and does not get it |

Write for somebody who has the problem now: plain words, short sentences, no "we", "our" or "us". Say "this app" or "the app".

## Write a guide

1. Add `site/guides/<part>/<name>.md` and its name to `site/src/sections.ts`.
2. The frontmatter has `title`, `description` and `words`: what people call the topic elsewhere, for the search.
3. Begin with code that does the thing, then say what matters about it. One page answers one question.
4. Say each fact once. A line with `{{core#Guards}}` takes a section from the README of a package, `{{core#@}}` the whole README, and `{{scope#…}}` a section of `docs/scope.md`.

Assume that the reader has an API key. Keys come from the environment, and no example prints one. Do not say that something was tried with a real service if it was not.

## Code in guides

- Each `ts` block is compiled, and names from blocks above it are known. `site/snippets/fixture.ts` has what pages take for granted, such as `tool` and `db`.
- Mark code that cannot stand alone as `ts loose`, or `|loose` after an include. Prefer to fix the code.
- `title="src/main.ts"` names a file.
- The code of the first page is the last block of `site/snippets/home.md`. It is compiled too, and `src/socket.ts` shows it with its types.
- `{{flow checkout}}` on a line of its own draws the workflow or graph `checkout` of that page. `scripts/flows.ts` runs the code of the page with clients that do nothing, and draws its `.graph`. Add one below each new flow. A new client in the fixture that is only declared goes into `idle` there.

## Run

- `pnpm --filter @lyen/site dev`: write with it. Types on hover are those of the start.
- `pnpm turbo run build --filter=@lyen/site`: everything, with the check of links, anchors and slashes.
- `pnpm --filter @lyen/site preview`: the build as GitHub Pages serves it, on port 4322.

Astro keeps rendered Markdown, so the build uses `--force`. Without it, types on hover are old.

## Links

Inside of the site, write `/lyen/agents/tools/` with the slash at the end: GitHub Pages redirects without it. When a page moves, add its old address to `redirects` in `sections.ts`.

## Found by search engines and agents

`src/seo.ts` gives each page a title of its own, JSON-LD and the address of its Markdown. A page needs a `description` that says what one can do with it, in 40 to 160 letters. `llms.txt` lists all pages. Crawlers do not read a `robots.txt` below `/lyen/`, so the sitemap has to be sent to them by hand. `proof` in `seo.ts` shows Google Search Console who owns the site. It works only once a stable release has it.

## Check

1. Build it, which checks code, links and anchors. Then look at the page in the preview, at 390 and 1440 px: a table or a long line of code can be right and still not fit.
2. Look for a word that only the page uses, and for the name that other tools have for it, in the search of the preview. The dev server has no search.
3. After removing something, search `site/dist` for it. Generated pages, `llms.txt` and the sitemap can still name it.

## Publish

`.github/workflows/docs.yml` publishes only stable releases, from their tag, after each run of `release` on `main`, also one that failed. The tag exists only once the packages are live on npm, so the site is never ahead of them. It sets `DOCS_RELEASED`, which turns links to GitHub into links to that release. Every other build is a preview and says so. `robots.txt` and `security.txt` are in `site/src/pages`. Crawlers read them only at the root of a domain, so they count once the site has a domain of its own.
