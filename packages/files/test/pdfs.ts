import { createCipheriv, hash } from 'node:crypto';

type Lock = { readonly hide: (data: Buffer) => Buffer; readonly entry: string };

function sha(...parts: readonly Uint8Array[]): Buffer {
  return hash('sha256', Buffer.concat(parts), 'buffer');
}

// AES-256, as in the extension level 3 of PDF 1.7.
function lock(password: string): Lock {
  const text = Buffer.from(password);
  const key = sha(Buffer.from('any key'));
  const zero = Buffer.alloc(16);
  const salt = { check: Buffer.from('to check'), open: Buffer.from('to  open') };
  const user = Buffer.concat([sha(text, salt.check), salt.check, salt.open]);
  const wrapper = createCipheriv('aes-256-cbc', sha(text, salt.open), zero).setAutoPadding(false);
  const wrapped = wrapper.update(key);
  const entry = [
    '/Filter /Standard /V 5 /R 5 /Length 256 /P -4 /StmF /StdCF /StrF /StdCF',
    '/CF << /StdCF << /CFM /AESV3 /Length 32 >> >>',
    `/U <${user.toString('hex')}> /UE <${wrapped.toString('hex')}>`,
    `/O <${'00'.repeat(48)}> /OE <${'00'.repeat(32)}> /Perms <${zero.toString('hex')}>`,
  ].join(' ');
  function hide(data: Buffer): Buffer {
    const cipher = createCipheriv('aes-256-cbc', key, zero);
    return Buffer.concat([zero, cipher.update(data), cipher.final()]);
  }
  return { hide, entry };
}

export type PdfOptions = {
  readonly title?: string;
  readonly password?: string;
  /** Replaces the list of pages in the file. */
  readonly kids?: string;
};

// Makes a PDF with one page per item, which is what the page draws.
export function make(pages: readonly string[], opts: PdfOptions = {}): Buffer {
  const { title, password, kids = pages.map((_page, at) => `${at * 2 + 4} 0 R`).join(' ') } = opts;
  const locked = password === undefined ? undefined : lock(password);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...pages.flatMap((draw, at) => {
      const id = at * 2 + 5;
      const plain = Buffer.from(draw, 'latin1');
      const data = locked?.hide(plain) ?? plain;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${id} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
        `<< /Length ${data.length} >>\nstream\n${data.toString('latin1')}\nendstream`,
      ];
    }),
    ...(title === undefined ? [] : [`<< /Title (${title}) >>`]),
  ];
  let text = '%PDF-1.4\n';
  const places = objects.map((object, at) => {
    const place = text.length;
    text += `${at + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(place).padStart(10, '0')} 00000 n \n`;
  });
  const size = objects.length + 1;
  const info = title === undefined ? '' : `/Info ${objects.length} 0 R`;
  const encrypt = locked ? `/Encrypt << ${locked.entry} >> /ID [(id) (id)]` : '';
  const table = `xref\n0 ${size}\n0000000000 65535 f \n${places.join('')}`;
  const end = `trailer\n<< /Size ${size} /Root 1 0 R ${info} ${encrypt} >>\nstartxref\n${text.length}\n%%EOF`;
  return Buffer.from(text + table + end, 'latin1');
}

// Draws lines of text. An empty line leaves a gap.
export function lines(...texts: readonly string[]): string {
  return `BT /F1 12 Tf 72 720 Td ${texts.map((text) => `(${text}) Tj 0 -14 Td`).join(' ')} ET`;
}
