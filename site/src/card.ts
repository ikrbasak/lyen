import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Renderer } from '@takumi-rs/core';
import { mark } from '#src/mark';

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

function svg(box: string, inner: string): string {
  const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`;
}

const images = {
  logo: svg(
    '0 0 288 104',
    `<path fill="#f2f4f5" d="${mark.body}" ${mark.fit}/><path fill="#e87578" d="${mark.piece}" ${mark.fit}/><path fill="#f2f4f5" d="${mark.word}"/>`,
  ),
  mark: svg(
    '4 4 56 56',
    `<path fill="#f2f4f5" d="${mark.body}"/><path fill="#e87578" d="${mark.piece}"/>`,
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
  <img src="${images.mark}" style="position:absolute;right:-110px;top:-70px;width:440px;height:440px" />
  <div style="display:flex;flex-direction:column;justify-content:space-between;width:100%;height:100%;padding:64px 72px">
    <img src="${images.logo}" style="width:180px;height:65px" />
    <div style="display:flex;flex-direction:column;width:780px">
      <div style="font-size:30px;font-weight:600;color:#e87578">${safe(part)}</div>
      <div style="margin-top:14px;font-size:${font}px;line-height:1.04;text-wrap:balance;font-weight:700;letter-spacing:-0.03em;color:#f2f4f5;${isCode ? "font-family:'JetBrains Mono';" : ''}">${safe(title)}</div>
      <div style="margin-top:24px;font-size:32px;line-height:1.35;text-wrap:balance;color:#95a0a6;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${safe(about)}</div>
    </div>
  </div>
</div>`;
  return renderer.render(html, { ...size, format: 'png' });
}

/** How large the icon for the home screen of a phone is. */
const icon = { width: 180, height: 180 } as const;

/**
 * Draws the icon for the home screen of a phone. The phone rounds its corners.
 *
 * @returns A PNG.
 */
export async function touch(): Promise<Uint8Array<ArrayBuffer>> {
  const html = `<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:#0e1113"><img src="${images.mark}" style="width:100px;height:100px" /></div>`;
  return renderer.render(html, { ...icon, format: 'png' });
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
