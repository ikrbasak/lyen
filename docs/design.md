# How Lyen looks

For the site, the logo and every picture of Lyen. `site/src/styles/theme.css` has the values, and this page the reasons. Change both together.

## Idea

The logo is a bold L whose corner is a socket, and a piece that fits into it: a tool and the client it needs. The piece is the only thing with a color. Use that color for what fits, what is chosen and what matters now, never as decoration. When much of a page is rose, nothing stands out.

## Colors

The site is always dark. Do not add a light theme or a switch.

| Name   | Value     | Variable                 | For                                           |
| ------ | --------- | ------------------------ | --------------------------------------------- |
| Rose   | `#e87578` | `--sl-color-accent`      | The piece, links, the chosen page, the banner |
| Pale   | `#f5c1c2` | `--sl-color-accent-high` | Rose on a rose background                     |
| Deep   | `#3a2526` | `--sl-color-accent-low`  | A background for rose                         |
| Ground | `#0e1113` | `--sl-color-black`       | The page                                      |
| Panel  | `#14181b` | `--panel`                | Code, notes, dialogs                          |
| Line   | `#252b30` | `--line`                 | Borders                                       |
| White  | `#f2f4f5` | `--sl-color-white`       | Headings, the body of the logo                |
| Text   | `#c2c9cd` | `--sl-color-gray-2`      | Text                                          |
| Quiet  | `#95a0a6` | `--sl-color-gray-3`      | What is read second                           |
| Amber  | `#ffc14d` | `--wrong`                | Errors                                        |

- Errors are amber and not red, because red next to rose looks the same.
- Coral and orange are out: they look like the brands of Claude and Svelte.
- On a light background, which only the icon of a browser tab has, the piece is `#c2484c` and the body `#14171a`.

## Type

Hanken Grotesk for text, and JetBrains Mono for code and keys. Both come with the site, load before the page is drawn, and have a fallback with the same measures. Headings are tight (`-0.015em` to `-0.035em`) and heavy (620 to 680).

## Logo

The mark fills a square of 56, with a stroke of 20, a gap of 4 and a piece of 32. Its corners are circles of 12, 16 and 36 around one point, so the gap is the same in the bend. The letters have a stroke of 11. `site/src/mark.ts` has the paths, and `/brand/` the files to download.

- `site/src/assets/logo-dark.svg` is the logo, and `site/public/favicon.svg` the mark alone.
- Never turn, outline or stretch it, and never give the body a color.
- Keep as much room around it as its stroke is wide. The mark is at least 16 px or 5 mm, and the logo 64 px or 20 mm wide.
- On a light ground the colors are those of `brand-print.css`. With one ink, or on a picture, the logo is white or black.
- In a large picture the mark may be cut off at the edge, as in the previews.

## Parts

- **Banner** (`Notice.astro`): on each page until Lyen leaves early alpha. Rose for a release, white for a preview.
- **Version** (`SiteTitle.astro`): beside the logo. It leads to the release, else the tag, else the pull request, else the commit.
- **First page** (`index.astro`): what to do comes first, so the command to install is in the first screen, and a click copies it. It is the only filled button, and as wide for each package manager. Beside it are two rings of light in small squares, white and rose (`light.ts`, `scenes.ts`), which leave the words in peace. On a phone they are above them. The steps of a run are columns of the same squares: rose waits for a person, and dark was lost. The code has neither squares nor a frame. Its `db` can be taken away, and then it shows what the compiler says.
- **Previews** (`card.ts`): one picture for each page, made at build time, with the mark cut off at the top right and clear of the words. The icon for the home screen of a phone comes from there too.
- **Drawings of workflows and graphs** (`scripts/draw.ts`, `flow.css`): made from `.graph` of the code on the page, never by hand. Steps have the shape of the piece, small boxes are what runs between them, cards behind a box mean once for each item, and broken lines are ways that may not be taken. A rose light goes along in the order of the run, and is off for people who want less motion. From left to right where that fits, else from top to bottom.
- **Brand page** (`brand.astro`, `brand.css`, `src/brand`): this document as a story, at `/brand/`. It has no header or footer, only a link home. The piece is the only rose thing on it, besides the sample of the color. It goes from socket to socket and always takes the straight way, as a small square. A socket holds it from 80% to 50% of the height of the window. Of the keys, `G` always has it, and the one that is pointed at gets a rose border. Words turn dark exactly where the piece lies on them (`ink.ts`). The first picture is the mark in small squares, drawn with WebGL (`cells.ts`), which stay in their places, grow when the page opens and shrink on the way down. The piece begins as the full stop of its title. While the page of squares turns into paper, the piece in it slowly takes the rose for a light ground. The run starts when Run is clicked, at any time but while it runs, and never by itself. Below it are 2,000 outlined boxes (`board.ts`). They flicker while it measures, and then as many turn white as runs fit in a frame. The two hundred squares are a page of the documentation (`palette.ts`), with exactly one in rose. It turns into paper square by square while it is read (`animation-timeline`), and is half paper in print. A table pairs the colors of both by role, each on the ground that it is for. At the end the piece comes apart into small squares while the page is scrolled, and they become a large one in a band of squares (`seat.ts`). The title there is the link to the quickstart, with an arrow instead of a full stop. On paper (`brand-print.css`, `print.ts`) it has a cover with the same squares, which fade out towards the title, dark ink on white, all sockets full, and the date of the print in UTC on the cover. The last page is the end of the screen, with a full stop instead of the arrow. The browser moves it together with the page (`ScrollTimeline`), so do not move it from a scroll event. The logo at the top has one color, and turns into an arrow when pointed at: the body is its head, the piece its shaft, and the word becomes `home` in the same letters. Without the script, or for less motion, each socket is full. Its colors, sizes and contrasts are read from the code when it is built, and its speed is measured on the device of the reader. Never write a number there by hand.
- **Footer** (`Footer.astro`): where to learn, the project, and security. Quiet, and the same on each page.
- **Notes**: a quiet panel. Only `caution` and `danger` have a rose edge.
- **Buttons**: at most one filled button on a page. The others are links.

## Rules

- **Nothing moves by itself.** Opening a menu, the search or a dialog must not push the page. What opens lies above it. Give everything that loads late its size from the start.
- **The header is the same on each page**, also on a phone: logo, version, search, menu.
- **Phones first get room, then looks.** No page scrolls sideways at 320 px, and a finger gets at least 44 px (`pointer: coarse` in `theme.css`).
- **One key for one action.** `src/keys.ts` has them all, and `?` shows them. Each control can be reached with the keyboard, and shows where the focus is.
- **Pages that are printed are documents**, with a cover, the date in UTC on it, and page numbers.
- Plain words, short sentences, no exclamation marks, no emoji.
