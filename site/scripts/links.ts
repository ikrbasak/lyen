// Checks the built site: each link inside of it must lead to a page and a heading that exist, and
// must have the final address, so that GitHub Pages need not redirect.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const cfg = {
  out: path.resolve(import.meta.dirname, '../dist'),
  base: '/lyen/',
  site: 'https://ikrbasak.github.io/lyen/',
} as const;

const files = new Set(await readdir(cfg.out, { recursive: true }));
const names = [...files].filter((name) => name.endsWith('.html'));
const pages = new Map(
  await Promise.all(
    names.map(async (name) => [name, await readFile(path.join(cfg.out, name), 'utf8')] as const),
  ),
);
const ids = new Map(
  [...pages].map(([name, text]) => [
    name,
    new Set([...text.matchAll(/ id="(?<id>[^"]+)"/gu)].map(({ groups }) => groups?.id)),
  ]),
);

// What is wrong with a link, or nothing.
function wrong(from: string, link: string): string | undefined {
  const [place = '', hash] = link.split('#');
  const isFolder = place.endsWith('/');
  const file = place === '' ? from : place.slice(cfg.base.length) + (isFolder ? 'index.html' : '');
  if (files.has(`${file}/index.html`)) {
    return 'has no slash at its end';
  }
  if (!files.has(file)) {
    return 'leads nowhere';
  }
  const isThere = hash === undefined || hash === '' || ids.get(file)?.has(decodeURIComponent(hash));
  return isThere === false ? 'leads to no heading' : undefined;
}

const bad = [...pages].flatMap(([name, text]) => {
  const links = [...text.matchAll(/ (?:href|src|content)="(?<to>[^"]+)"/gu)].map(({ groups }) =>
    (groups?.to ?? '').replace(cfg.site, cfg.base).replaceAll('&amp;', '&'),
  );
  return [...new Set(links)]
    // The page for wrong addresses names itself, and has no address.
    .filter((link) => link !== '/lyen/404/')
    .filter((link) => link.startsWith(cfg.base) || link.startsWith('#'))
    .flatMap((link) => {
      const why = wrong(name, link);
      return why === undefined ? [] : [`${name}: ${link} ${why}`];
    });
});
if (bad.length > 0) {
  throw new Error(`${bad.length} links are wrong:\n${bad.join('\n')}`);
}
console.log(`Checked the links of ${names.length} pages`);
