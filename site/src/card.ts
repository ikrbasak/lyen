import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Renderer } from '@takumi-rs/core';

/** The size that the apps which show previews ask for. */
export const size = { width: 1200, height: 630 } as const;

// Where `node_modules` is. Astro builds from the folder of the site.
const fonts = path.resolve('node_modules/@fontsource-variable');

const files = [
  ['Hanken Grotesk', 'hanken-grotesk/files/hanken-grotesk-latin-wght-normal.woff2'],
  ['JetBrains Mono', 'jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2'],
] as const;

const renderer = new Renderer();
for (const [name, file] of files) {
  await renderer.registerFont({ name, data: await readFile(path.join(fonts, file)) });
}

const mark = {
  body: 'M4 4h20v20a16 16 0 0 0 16 16h20v20H40A36 36 0 0 1 4 24z',
  piece: 'M28 4h32v32H40a12 12 0 0 1-12-12z',
  word: 'M100 4h11v50a11 11 0 0 0 11 11h3v11h-3a22 22 0 0 1-22-22zM132 26h11v28a11 11 0 0 0 11 11h11v-39h11v52a22 22 0 0 1-22 22h-16v-11h16a11 11 0 0 0 11-11v-2h-11a22 22 0 0 1-22-22zM230 58v-10a22 22 0 0 0-44 0v6a22 22 0 0 0 22 22h18v-11h-18a11 11 0 0 1-10.250-7zm-11-10h-22a11 11 0 0 1 22 0zM240 76v-50h22a22 22 0 0 1 22 22v28h-11v-28a11 11 0 0 0-11-11h-11v39z',
} as const;

function svg(box: string, inner: string): string {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`;
}

const fit = 'transform="translate(-1.143 -1.143) scale(1.2857)"';
const images = {
  logo: svg(
    '0 0 288 104',
    `<path fill="#f2f4f5" d="${mark.body}" ${fit}/><path fill="#e87578" d="${mark.piece}" ${fit}/><path fill="#f2f4f5" d="${mark.word}"/>`,
  ),
  // The body is only a shade, so that the piece is what the eye finds first.
  mark: svg(
    '4 4 56 56',
    `<path fill="#1a1f23" d="${mark.body}"/><path fill="#e87578" d="${mark.piece}"/>`,
  ),
} as const;

function safe(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('`', '');
}

// How much more room a letter of code takes.
const wide = 1.5;

// A long title is smaller, so that it stays in three lines.
const steps = [
  { chars: 16, title: 92 },
  { chars: 30, title: 76 },
  { chars: Number.POSITIVE_INFINITY, title: 60 },
] as const;

/** What a picture says. */
export type Card = {
  /** The part of the site, such as `Agents`. */
  readonly part: string;
  readonly title: string;
  readonly about: string;
};

/**
 * Draws the picture that a link to a page shows in a chat or a feed.
 *
 * @param card - What it says.
 * @returns A PNG.
 */
export async function draw(card: Card): Promise<Uint8Array<ArrayBuffer>> {
  const { part, title, about } = card;
  const isCode = title.endsWith('()') || title.startsWith('@') || part.startsWith('@');
  const chars = isCode ? title.length * wide : title.length;
  const font = steps.find((one) => chars <= one.chars)?.title;
  const html = `
<div style="display:flex;position:relative;width:100%;height:100%;background:#0e1113;font-family:'Hanken Grotesk';overflow:hidden">
  <img src="${images.mark}" style="position:absolute;right:-150px;top:-90px;width:560px;height:560px" />
  <div style="display:flex;flex-direction:column;justify-content:space-between;width:100%;height:100%;padding:64px 72px">
    <img src="${images.logo}" style="width:180px;height:65px" />
    <div style="display:flex;flex-direction:column;width:860px">
      <div style="font-size:30px;font-weight:600;color:#e87578">${safe(part)}</div>
      <div style="margin-top:14px;font-size:${font}px;line-height:1.04;font-weight:700;letter-spacing:-0.03em;color:#f2f4f5;${isCode ? "font-family:'JetBrains Mono';" : ''}">${safe(title)}</div>
      <div style="margin-top:24px;font-size:32px;line-height:1.35;color:#95a0a6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${safe(about)}</div>
    </div>
  </div>
</div>`;
  return renderer.render(html, { ...size, format: 'png' });
}

/**
 * Draws the picture for links to the front page: the mark, as large as it gets.
 *
 * @returns A PNG.
 */
export async function cover(): Promise<Uint8Array<ArrayBuffer>> {
  const large = 'transform="translate(570 -42) scale(10.5)"';
  const image = svg(
    `0 0 ${size.width} ${size.height}`,
    `<path fill="#f2f4f5" d="${mark.body}" ${large}/><path fill="#e87578" d="${mark.piece}" ${large}/><path fill="#f2f4f5" d="${mark.word}" transform="translate(-110 231.4) scale(1.902)"/>`,
  );
  const html = `<div style="display:flex;width:100%;height:100%;background:#0e1113"><img src="${image}" style="width:100%;height:100%" /></div>`;
  return renderer.render(html, { ...size, format: 'png' });
}
