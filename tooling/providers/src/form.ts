import { need } from '#src/json';

/** One part of a form. */
export type Field = {
  readonly name: string;
  /** The name of the file, if it is one. */
  readonly file: string | undefined;
  readonly type: string | undefined;
  readonly data: Buffer;
};

const gap = '\r\n\r\n';
const line = '\r\n';

/**
 * Reads a form with files.
 *
 * @param type - The `content-type` of the request.
 * @param body - The request.
 * @returns Its parts.
 */
export function form(type: string, body: Buffer): readonly Field[] {
  const edge = /^multipart\/form-data;.*boundary="?(?<edge>[^";]+)/u.exec(type)?.groups?.edge;
  need(edge !== undefined, 'Could not parse multipart form');
  // One byte is one letter here, so the files stay as they are.
  const parts = body.toString('latin1').split(`--${edge}`).slice(1, -1);
  return parts.map((part) => {
    const at = part.indexOf(gap);
    const head = part.slice(0, at);
    const { name = '' } = /[; ]name="(?<name>[^"]*)"/u.exec(head)?.groups ?? {};
    return {
      name,
      file: /filename="(?<file>[^"]*)"/u.exec(head)?.groups?.file,
      type: /content-type: *(?<type>\S+)/iu.exec(head)?.groups?.type,
      data: Buffer.from(part.slice(at + gap.length, -line.length), 'latin1'),
    };
  });
}
