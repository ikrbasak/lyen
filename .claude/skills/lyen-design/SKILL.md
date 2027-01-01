---
name: lyen-design
description: How Lyen looks and behaves, with its colors, type, logo and rules for phones, motion and keys. Use before changing any style, component, page layout, icon, picture or preview of the documentation site in `site/`, when making a picture, slide or README image for Lyen, and when a page looks wrong on a phone or jumps when something opens.
---

# Design

Read `docs/design.md` first. It has the values and the reasons, and it changes together with `site/src/styles/theme.css`.

## Where things are

- `site/src/styles/theme.css`: all values, and what overrides Starlight. Everything is in `@layer lyen`, which wins over the layers of Starlight.
- `site/src/components`: what replaces a component of Starlight (`astro.config.ts` lists them), and parts of the first page.
- `site/src/pages/brand.astro` with `src/brand`: the brand page. It is the only one without Starlight, so nothing of `theme.css` applies there.
- `site/src/mosaic.ts` and `site/src/card.ts` have the colors a second time, because a canvas and a PNG cannot read CSS. So do the two SVG files. Search for the old value in `site/` after changing one.

## What goes wrong

- Starlight changes at `50rem`. Below that, the sidebar is a popover, and pages without a sidebar get `Menu.astro`. `theme.css` styles the button of both, so check both.
- Rules for `pointer: coarse` only apply to touch. A narrow window of a desktop browser does not show them, so test with touch on.
- A scroll bar that goes away moves the page on systems where it takes room. macOS hides that. `scrollbar-gutter` on `html` keeps the place.
- `100vw` includes the scroll bar, and so scrolls sideways unless a parent clips it.

## Check

Build the site, run `pnpm --filter @lyen/site preview`, and look at it with Playwright, which `packages/browser` has. Look at the pictures, not only at numbers.

1. `/`, `/examples/`, `/agents/tools/`, `/reference/core/types/` and `/404.html`, at 320, 390, 768 and 1440 px, the narrow ones with `isMobile` and `hasTouch`.
2. `scrollWidth` is not larger than `clientWidth`.
3. Open and close the menu, "On this page" and the search: the heading and the header stay where they are. A `PerformanceObserver` for `layout-shift` finds nothing while a page loads.
4. Text has a contrast of 4.5 to 1 or more.
