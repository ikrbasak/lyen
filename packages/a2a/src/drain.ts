/** The most that is read of a body, and what to throw if there is more. */
export type Limit = { readonly max: number; readonly error: () => Error };

// Reads a body, and stops as soon as it is too long.
export async function drain(
  body: ReadableStream<Uint8Array> | null,
  { max, error }: Limit,
): Promise<string> {
  const parts: Uint8Array[] = [];
  let count = 0;
  for await (const chunk of body ?? []) {
    count += chunk.byteLength;
    if (count > max) {
      throw error();
    }
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString('utf8');
}

// What an event says, without its comments and other fields.
function dataof(block: string): string {
  const lines = block.split(/\r\n|\r|\n/u).filter((line) => line.startsWith('data:'));
  return lines.map((line) => line.slice('data:'.length).replace(/^ /u, '')).join('\n');
}

// An empty line is at most four signs, of which three can have come before.
const cfg = { gap: 3 } as const;
const gap = /\r\n\r\n|\n\n|\r\r/u;

// Reads server-sent events. The limit is for all of them together.
export async function* sse(
  body: ReadableStream<Uint8Array>,
  { max, error }: Limit,
  touch: () => void,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let [rest, count] = ['', 0];
  for await (const chunk of body) {
    touch();
    count += chunk.byteLength;
    if (count > max) {
      throw error();
    }
    const more = decoder.decode(chunk, { stream: true });
    // Searching all of a long event again for each piece of it would take too long.
    const ended = gap.test(rest.slice(-cfg.gap) + more);
    rest += more;
    const parts = ended ? rest.split(gap) : [rest];
    rest = parts.pop() ?? '';
    for (const block of parts) {
      const data = dataof(block);
      if (data !== '') {
        yield data;
      }
    }
  }
}
