type Sign = { readonly at: number; readonly text: string };

// How the files of each kind begin. https://mimesniff.spec.whatwg.org/#matching-an-image-type-pattern
const kinds: readonly { readonly media: string; readonly signs: readonly Sign[] }[] = [
  { media: 'image/png', signs: [{ at: 0, text: '\u0089PNG\r\n\u001A\n' }] },
  { media: 'image/jpeg', signs: [{ at: 0, text: '\u00FF\u00D8\u00FF' }] },
  { media: 'image/gif', signs: [{ at: 0, text: 'GIF8' }] },
  {
    media: 'image/webp',
    signs: [
      { at: 0, text: 'RIFF' },
      { at: 8, text: 'WEBPVP' },
    ],
  },
];

const cfg = { head: 16 } as const;

/**
 * Finds out the kind of a picture from its first bytes.
 *
 * @param bytes - The file.
 * @returns The media type, or nothing if it is none that models read.
 */
export function pictureof(bytes: Uint8Array): string | undefined {
  const head = Buffer.from(bytes.subarray(0, cfg.head)).toString('latin1');
  return kinds.find(({ signs }) => signs.every(({ at, text }) => head.startsWith(text, at)))?.media;
}
