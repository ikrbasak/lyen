import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';

/** What to do wrong when making a file. */
export type Flaws = { readonly flags?: number; readonly crc?: number; readonly plain?: boolean };

// Writes numbers of two or four bytes, each at its place.
function bytes(size: number, two: Record<number, number>, four: Record<number, number>): Buffer {
  const res = Buffer.alloc(size);
  for (const [at, value] of Object.entries(two)) {
    res.writeUInt16LE(value, Number(at));
  }
  for (const [at, value] of Object.entries(four)) {
    res.writeUInt32LE(value, Number(at));
  }
  return res;
}

const squash = promisify(deflateRaw);

// Makes a zip file of texts, or of bytes.
export async function zip(
  files: Readonly<Record<string, string | Buffer>>,
  { flags = 0, crc, plain = false }: Flaws = {},
): Promise<Buffer> {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const packed = plain ? data : await squash(data);
    const title = Buffer.from(name);
    const about = bytes(
      26,
      { 0: 20, 2: flags, 4: plain ? 0 : 8, 22: title.length },
      { 10: crc ?? crc32(data), 14: packed.length, 18: data.length },
    );
    parts.push(Buffer.from('PK\u{3}\u{4}'), about, title, packed);
    index.push(Buffer.from('PK\u{1}\u{2}\u{14}\0'), about, bytes(14, {}, { 10: offset }), title);
    offset += 30 + title.length + packed.length;
  }
  const count = index.length / 4;
  const list = Buffer.concat(index);
  const end = bytes(18, { 4: count, 6: count }, { 8: list.length, 12: offset });
  return Buffer.concat([...parts, list, Buffer.from('PK\u{5}\u{6}'), end]);
}

const base = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// The links of one part to others, as `[id, type, target]`. Addresses of the web are marked as such.
export function rels(...list: readonly (readonly [string, string, string])[]): string {
  const all = list.map(
    ([id, type, target]) =>
      `<Relationship Id="${id}" Type="${base}/${type}" Target="${target}"${target.includes('://') ? ' TargetMode="External"' : ''}/>`,
  );
  return `<?xml version="1.0"?><Relationships>${all.join('')}</Relationships>`;
}

function core(title: string): string {
  return `<cp:coreProperties><dc:title>${title}</dc:title></cp:coreProperties>`;
}

/** What is added to a file of Word. */
export type Extras = Readonly<Record<string, string>> & { readonly title?: string };

// A file of Word with this body. Other parts, such as `styles`, are found by their names.
export async function word(body: string, { title = '', ...extras }: Extras = {}): Promise<Buffer> {
  const names = Object.keys(extras).filter((name) => name !== 'links');
  return zip({
    '_rels/.rels': rels(
      ['a', 'officeDocument', 'word/document.xml'],
      ['b', 'metadata/core-properties', 'docProps/core.xml'],
    ),
    'docProps/core.xml': core(title),
    'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': rels(
      ...names.map((name): [string, string, string] => [name, name, `${name}.xml`]),
      ['web', 'hyperlink', extras.links ?? 'https://a.test/x'],
    ),
    ...Object.fromEntries(names.map((name) => [`word/${name}.xml`, extras[name] ?? ''])),
  });
}

// A paragraph of Word.
export function para(text: string, props = ''): string {
  return `<w:p>${props === '' ? '' : `<w:pPr>${props}</w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
}

// A file of PowerPoint. Each slide is what its tree holds, with notes if it has any.
export async function deck(
  slides: readonly { readonly tree: string; readonly notes?: string; readonly hidden?: boolean }[],
): Promise<Buffer> {
  const all = slides.map(({ tree, notes, hidden }, at): [string, string][] => [
    [
      `ppt/slides/s${at}.xml`,
      `<p:sld${hidden === true ? ' show="0"' : ''}><p:cSld><p:spTree>${tree}</p:spTree></p:cSld></p:sld>`,
    ],
    [
      `ppt/slides/_rels/s${at}.xml.rels`,
      rels(['n', 'notesSlide', `../notes/n${at}.xml`], ['web', 'hyperlink', 'https://a.test/x']),
    ],
    ...(notes === undefined
      ? []
      : [[`ppt/notes/n${at}.xml`, `<p:notes>${notes}</p:notes>`] satisfies [string, string]]),
  ]);
  const ids = slides.map((_slide, at) => `<p:sldId id="${256 + at}" r:id="r${at}"/>`);
  return zip({
    '_rels/.rels': rels(['a', 'officeDocument', '/ppt/presentation.xml']),
    'ppt/presentation.xml': `<p:presentation><p:sldIdLst>${ids.join('')}</p:sldIdLst></p:presentation>`,
    // Listed backwards, because only the presentation knows the order.
    'ppt/_rels/presentation.xml.rels': rels(
      ...slides
        .map((_slide, at): [string, string, string] => [`r${at}`, 'slide', `slides/s${at}.xml`])
        .toReversed(),
    ),
    ...Object.fromEntries(all.flat()),
  });
}

// A shape on a slide, with the kind of its place.
export function shape(kind: string, ...paras: readonly string[]): string {
  const place = kind === '' ? '' : `<p:ph type="${kind}"/>`;
  return `<p:sp><p:nvSpPr><p:cNvPr id="1" name="x"/><p:nvPr>${place}</p:nvPr></p:nvSpPr><p:txBody>${paras.join('')}</p:txBody></p:sp>`;
}

// A paragraph on a slide.
export function line(text: string, props = ''): string {
  return `<a:p>${props}<a:r><a:rPr/><a:t>${text}</a:t></a:r></a:p>`;
}

/** A sheet of Excel, with the state it is in. */
export type Tab = { readonly name: string; readonly rows: string; readonly state?: string };

// A file of Excel.
export async function book(
  tabs: readonly Tab[],
  { strings = '', styles = '', props = '' }: Readonly<Record<string, string>> = {},
): Promise<Buffer> {
  const list = tabs.map(
    ({ name, state = 'visible' }, at) =>
      `<sheet name="${name}" sheetId="${at + 1}" state="${state}" r:id="r${at}"/>`,
  );
  return zip({
    '_rels/.rels': rels(['a', 'officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `<workbook>${props}<sheets>${list.join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ...tabs.map((_tab, at): [string, string, string] => [
        `r${at}`,
        'worksheet',
        `worksheets/s${at}.xml`,
      ]),
      ['s', 'sharedStrings', 'sharedStrings.xml'],
      ['t', 'styles', 'styles.xml'],
    ),
    'xl/sharedStrings.xml': `<sst>${strings}</sst>`,
    'xl/styles.xml': `<styleSheet>${styles}</styleSheet>`,
    ...Object.fromEntries(
      tabs.map(({ rows }, at) => [
        `xl/worksheets/s${at}.xml`,
        `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
      ]),
    ),
  });
}

// A row of Excel, with texts and numbers.
export function row(at: number, ...cells: readonly (string | number)[]): string {
  const all = cells.map((value, column) => {
    const ref = `${String.fromCodePoint(65 + column)}${at}`;
    return typeof value === 'number'
      ? `<c r="${ref}"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
  });
  return `<row r="${at}">${all.join('')}</row>`;
}
