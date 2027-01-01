---
name: lyen-design
description: How Lyen looks and behaves, with its colors, type, logo and rules for phones, motion, hover, keys and print. Use before changing any style, component, page layout, icon, animation, picture or preview of the documentation site in `site/`, before any change to the brand page or its print version, when making a picture, slide, PDF or README image for Lyen, and when a page looks wrong on a phone or on paper, jumps when something opens, or feels jerky.
---

# Design

Read `docs/design.md` first. It has the values and the reasons, and it changes together with `site/src/styles/theme.css`.

## Where things are

- `site/src/styles/theme.css`: all values, and what overrides Starlight. Everything is in `@layer lyen`, which wins over the layers of Starlight.
- `site/src/components`: what replaces a component of Starlight (`astro.config.ts` lists them), and parts of the first page.
- `site/src/pages/brand.astro` with `src/brand`: the brand page. Read `brand.md` next to this file before changing it, on screen or on paper. It is the only one without Starlight, so nothing of `theme.css` applies there.
- `site/src/light.ts` draws the squares of the first page, and `site/src/scenes.ts` says where they are. To keep words free of light, give them `data-near`.
- `site/src/card.ts` has the colors a second time, because a PNG cannot read CSS. So do the two SVG files. Search for the old value in `site/` after changing one.

## What was decided

These came out of reviews of the site. Each was done differently first, and sent back.

- **Smaller than it seems right.** Logos, closing lines and labels were too large each time. Start small, and let only the heading of a section be big.
- **Motion is smooth or absent.** It starts and ends at the speed of what it touches, takes the direct way, and never makes a detour to an edge. Two things that belong together follow one value, not two animations of the same length.
- **Nothing pops.** A border, a word or a color changes where and when the thing that changes it arrives, neither before nor after it.
- **An effect runs once** and then rests, such as a wave from left to right. Nothing goes on flickering at random.
- **Hover is small:** a border or a brighter word. It moves nothing large, and nothing important shows only on hover.
- **What looks like a button does something.** If it has no use, it is not a button, and has no click.
- **Samples show the exact color,** always, with the value next to them.
- **Pictures mean something.** A grid of squares in order of color was boring; the same squares as a page of the documentation were not.
- **Code fits** without a scroll bar at each width from 320 px on. Break the line in the code, and then scale the type.
- **Numbers come from the code** when the site is built, or from the device of the reader. None is typed by hand.
- **Words follow the design.** When a change makes a sentence untrue, change the sentence in the same step.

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
5. For anything that moves, take several pictures on the way and not only one at the end: wrong colors, ghosts and late words only show there. Measure the largest jump between frames too.
6. Look at a low window as well, such as 1440 by 600. Ways and stops depend on its height.
7. For the brand page, print it to A4 and Letter, and look at each page.
8. Try what runs in a worker with `pnpm --filter @lyen/site dev` too. That server does not read `worker.plugins`, so the build can work while it does not.
