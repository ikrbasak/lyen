# The brand page

`/brand/` tells how Lyen looks, sounds and behaves, like a case study. It must be unlike every other page, and prove what it says. `docs/design.md` says what each part does now. This file says what must stay true when it changes.

## Screen

- No usual header or footer. The only way out at the top is the logo, which turns into an arrow with `home`. All of it keeps one color, also the head of the arrow. `--part` drives the arrow and the word, so they cannot drift apart.
- **The rose piece is the thread.** It lies above everything (`z-index` 10), except the dark copies of words.
- It goes **straight** from socket to socket. Lanes at the side that avoid words were tried and dropped, because it looked lost there.
- A socket takes it at **80%** of the height of the window, from the top, and lets it go at **50%**.
- The gap between body and piece is as wide in the bend as on the straight parts, because their corners are circles around one point. So the piece always has the corner `--round`. Measure the gap after any change to a socket.
- Each section with a place for it has a socket, also the logo below "The word has the same corner".
- Always the same socket: `G` of the keys, `core` of the packages. It does not follow the mouse.
- The first picture has to catch the eye: the mark in thousands of small squares, from edge to edge (`cells.ts`, `field.ts`, `points.ts`). They never leave their places: they grow one after the other when the page opens, from the bottom left, and shrink in the same order when it is scrolled on. Their size and light are those of the end, so change `field.ts` and `band.ts` together. Squares that fly apart, or make room for the pointer, were dropped as too much. Light goes over them in a slow wave. The piece begins as the full stop of the title. Nothing else is there: no facts, and no words that tell people to follow the piece. With less motion the squares stand still, and without WebGL the mark itself is there. Dropped before: a small mark in the corner, a mark cut off by the window, the layout of the printed cover, and a window filled with rose. The printed cover has markup of its own (`.cover`) and the same squares, as shapes (`sheet.ts`): from the top right edge down to the line, fading out towards the title at the bottom left.
- On the way to the socket on paper the rose gets darker bit by bit, and lighter again after it. Never switch a color at once when the piece arrives.
- The edge of a socket stays until the piece fills it.
- A word in a socket is white on the page and dark on the piece, cut exactly at its edge. `ink.ts` does that with a copy, and a socket must not have a layer of its own, or the copy lies below the piece.
- The full stop of "lien" is the piece. It grows with the weight of the type, and blinks.
- `G`, `E` and `R` are links to the quickstart, the examples and the reference, and work as `g g`, `g e` and `g r`, as in the documentation. The one that is pointed at gets a rose border.
- The run starts only when Run is clicked, never by itself. Run can be clicked at any time and as often as wanted, wherever the piece is. While it runs, a click does nothing and the cursor says so. Below it are 2,000 boxes, always the same number, each with room for one run. They are outlines at first. While it measures they have a dim fill, and a few at random light up in white or rose. Then as many as fit in a frame turn white, from the first on, and the others are outlines again. Dropped before: runs that fly through sockets, a line that fills, and a wave.
- The drawing of the mark has its lines where the mark has edges: 4, 24, 28 and 60 across, and 4, 36, 40 and 60 down. The piece covers the two small circles while it is there. Nothing is drawn on it.
- Circles of the drawing are closed: a dash as long as the circle leaves a gap, so it is a little longer.
- What holds for the logo is **one drawing** with its texts around it, each at the end of a line that leads to what it is about: room, stroke, corners and the smallest sizes. Separate sections for the word and for the room around it were dropped.
- Dark and light are **one palette**. One page in squares turns from the dark into paper, from corner to corner, while it is read. On paper, and for less motion, it is half of each. Two copies of it next to each other looked like a template. The table below has one row for each role: both colors as whole blocks, each on the ground that it is for, under "On a dark page" and "On a light page". Small samples with one color cut into the other were dropped, because nobody could tell how to use them. A light section of its own felt like a second guide.
- The guide says what somebody needs who uses the logo: the room around it (as wide as the stroke), the smallest sizes (the mark 16 px or 5 mm, the logo 64 px or 20 mm wide), what not to do, both sets of colors with their contrast, and how to write the name. The colors for a light ground are read from `brand-print.css`.
- Nothing about the weight of the page or the number of its requests. Sizes of packages are fine, and measured.
- The last socket is `core` of the packages. From there the piece leaves in one, above everything as always, and comes apart only when the last section appears, into small squares, which fly to the right corner of the last section and become a large piece in a band of squares (`seat.ts`). They follow the scrolling and nothing else, so they stand still when the reader does. They go to the side first and pass behind the title.
- The title of the last section is the link to the quickstart, and the only one there. An arrow to the top right is in the place of its full stop. As long as it is pointed at, the arrow leaves and comes in again, over and over with a long rest, and the large piece is full. No "Get started", no button, and no arrow in the piece. Dropped before: a command that copies itself, a mark in the middle (boring), a field of small marks, the window as a logo (it looked different on each screen), and a window filled with rose.
- The line at the end is "Now build something that fits", which the owner chose over others.

## Motion

- The way is worked out once, as keyframes on a `ScrollTimeline`. Never move the piece from a scroll event. Without that timeline, a paused animation follows the scroll.
- Give each keyframe every value that the animation changes. Without one, the browser drifts to the next that has it.
- Change a running way with `setKeyframes`. A new animation shows one frame without it.
- At both ends of a way the piece rests on the page, so that there is no jolt.
- With less motion, or without the script, each socket is full and nothing else moves. Check both.
- Fade between colors of the same kind. From `color-mix()` to a plain color, Chrome shows yellow on the way.

## Paper

`brand-print.css` has the looks, and `print.ts` the date. The button "Print this guide" and the print command of the browser give the same.

- It is a document and not a picture of the screen: a cover, then sections, with dark ink on white and the rose for a light ground, `#c2484c`.
- The cover has the mark and the title, and not the logo at the top as well. It says what it is, the version, the address of the newest one, and **when it was printed**, in UTC, such as `Friday, 1st Jan, 2027 (UTC)`. The date is made at the moment of printing (`beforeprint`) and is **only on the cover**. The other pages have only their number.
- The last page is the end of the screen on paper, from edge to edge: the title with a plain full stop instead of the arrow, and the band with the piece (`finale` in `sheet.ts`). All its squares have one size, without the light of the screen. It has no number.
- All sockets are full. Samples of colors and the picture of two hundred squares keep the colors of the screen. That picture is as wide as the text area, and on one page with the whole table.
- Leave out what needs a screen: the slider, the run, downloads, and words such as "press" or "follow". Mark those words with `screen`, and what is only for paper with `paper-only`.
- No heading at the bottom of a page without its text, no picture across two pages, and no page with one line. Check A4 and Letter.
- Sizes that are named are true: a mark of 128 px is larger than one of 72.
