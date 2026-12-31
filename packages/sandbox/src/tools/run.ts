import type { RunOptions, Sandbox } from '#src/sandbox';
import type { Command } from '#src/tools/input';
import { cut } from '#src/tools/text';

/** What a program did, as an agent learns it. */
export type Ran = {
  readonly code: number;
  /** Why it was stopped, if it did not end by itself. */
  readonly stopped?: 'time' | 'output';
  /** What it wrote on both channels, in the order it came. The middle is left out if it is long. */
  readonly text: string;
  /** How many characters it wrote. */
  readonly size: number;
  /** Where the whole output is, if it was cut. */
  readonly file?: string;
};

const folder = '.output';

// Keeps a long output next to the other files, where the agent can read or search it. Without room
// for it, the agent still learns how the program ended.
async function keep(
  box: Sandbox,
  text: string,
  signal: AbortSignal | undefined,
): Promise<string | undefined> {
  const file = `${folder}/${crypto.randomUUID()}.txt`;
  try {
    // So that Git leaves the folder alone.
    await box.write(`${folder}/.gitignore`, '*\n', { signal });
    await box.write(file, text, { signal });
    return file;
  } catch {
    signal?.throwIfAborted();
    return undefined;
  }
}

export async function ran(
  box: Sandbox,
  { program, args }: Command,
  { show, output, ...opts }: RunOptions & { readonly show: number },
): Promise<Ran> {
  const pieces: string[] = [];
  const { code, stopped } = await box.run([program, ...args], {
    ...opts,
    output: (piece) => {
      pieces.push(piece.text);
      output?.(piece);
    },
  });
  const text = pieces.join('');
  const end = { code, ...(stopped && { stopped }), size: text.length };
  if (text.length <= show) {
    return { ...end, text };
  }
  const file = await keep(box, text, opts.signal);
  return { ...end, text: cut(text, show), ...(file !== undefined && { file }) };
}

const ends = {
  time: 'Stopped, because it took too long.',
  output: 'Stopped, because it wrote too much.',
} as const;

// The end and the file come first, because a shortened result keeps only its start.
export function shown({ code, stopped, text, size, file }: Ran): string {
  const end = stopped ? ends[stopped] : `Exit code ${code}.`;
  const kept =
    file === undefined
      ? 'The rest could not be kept.'
      : `All of it is in the file ${file}: read or search that instead of running it again.`;
  const note = text.length === size ? '' : ` It wrote ${size} characters. ${kept}`;
  return `[${end}${note}]\n${text}`;
}
