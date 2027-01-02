import { Buffer } from 'node:buffer';
import path from 'node:path';
import { clean } from '#src/clean';
import { FileError } from '#src/error';
import { walk } from '#src/office/xml';
import type { Visitor } from '#src/office/xml';
import { unzip } from '#src/office/zip';

// Files from before 2007, and new ones with a password, are not zip files but begin like this.
const old = { mark: Buffer.from('D0CF11E0A1B11AE1', 'hex'), locked: 'EncryptedPackage' } as const;

/** A link from one part to another, or to an address of the web. */
export type Link = { readonly type: string; readonly target: string; readonly outside: boolean };

/** A file of Word, PowerPoint or Excel, which all are parts with links between them. */
export type Pack = {
  /** The part that all others hang on. */
  readonly main: string;
  title(): Promise<string>;
  /** Goes through a part, if there is one. Says whether there is. */
  walk(part: string | undefined, visitor: Visitor): Promise<boolean>;
  links(part: string): Promise<ReadonlyMap<string, Link>>;
};

// The address of the first link of a kind, which is the end of its name.
export function find(links: ReadonlyMap<string, Link>, type: string): string | undefined {
  return links.values().find((link) => link.type.endsWith(`/${type}`))?.target;
}

function check(data: Uint8Array): void {
  const file = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (!file.subarray(0, old.mark.length).equals(old.mark)) {
    return;
  }
  throw file.includes(old.locked, 0, 'utf16le')
    ? new FileError('locked', 'needs a password. Save it without one')
    : new FileError('damaged', 'is in the format from before 2007. Save it in the new one');
}

// Opens a file. Throws if it is not one of these, or is locked.
export async function open(data: Uint8Array): Promise<Pack> {
  check(data);
  const zip = unzip(data);

  async function visit(part: string | undefined, visitor: Visitor): Promise<boolean> {
    const bytes = part === undefined ? undefined : await zip.read(part);
    if (bytes) {
      walk(bytes, visitor);
    }
    return bytes !== undefined;
  }

  async function links(part: string): Promise<ReadonlyMap<string, Link>> {
    const { dir, base } = path.posix.parse(part);
    const res = new Map<string, Link>();
    await visit(path.posix.join(dir, '_rels', `${base}.rels`), {
      open: (name, attrs): void => {
        const target = attrs.get('Target');
        if (name === 'Relationship' && target !== undefined) {
          const outside = attrs.get('TargetMode') === 'External';
          res.set(attrs.get('Id') ?? '', {
            type: attrs.get('Type') ?? '',
            target: outside ? target : path.posix.resolve('/', dir, target).slice(1),
            outside,
          });
        }
      },
    });
    return res;
  }

  const root = await links('');
  const main = find(root, 'officeDocument');
  if (main === undefined) {
    throw new Error('it is not a file of this kind');
  }

  async function title(): Promise<string> {
    const parts: string[] = [];
    let inside = false;
    await visit(find(root, 'core-properties'), {
      open: (name): void => {
        inside = name === 'title';
      },
      close: (): void => {
        inside = false;
      },
      text: (text): void => {
        if (inside) {
          parts.push(text);
        }
      },
    });
    return clean(parts.join('')).replaceAll(/\s+/gu, ' ').trim();
  }

  const pack: Pack = { main, title, walk: visit, links };
  return pack;
}

// Goes through the main part, and throws if it is of another kind of file.
export async function enter(pack: Pack, root: string, visitor: Visitor): Promise<void> {
  let found = false;
  const there = await pack.walk(pack.main, {
    ...visitor,
    open: (name, attrs): void => {
      found ||= name === root;
      visitor.open?.(name, attrs);
    },
  });
  if (!there || !found) {
    throw new Error(there ? 'it is of another kind' : 'its main part is missing');
  }
}
