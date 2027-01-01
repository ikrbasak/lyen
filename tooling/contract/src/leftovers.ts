import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { Socket } from 'node:net';
import { kill, pid } from 'node:process';
import { text } from 'node:stream/consumers';

/** The label of every container of the tests. Its value is how the name of the container begins. */
export const label = 'dev.lyen.test';

// Sandboxes have a label of their own, with the same value.
const labels = [label, 'dev.lyen.sandbox'] as const;
const start = 'lyen-test-';

export async function docker(args: readonly string[]): Promise<string> {
  const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const done = once(child, 'close');
  const [out, problem] = await Promise.all([text(child.stdout), text(child.stderr)]);
  await done;
  if (child.exitCode !== 0) {
    throw new Error(`docker ${args.join(' ')} failed: ${problem}`);
  }
  return out.trim();
}

function alive(owner: number): boolean {
  try {
    return kill(owner, 0);
  } catch (error) {
    // It is there, but belongs to someone else.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** A container, with its name and the values of its labels. */
export type Found = { readonly name: string; readonly marks: readonly string[] };

/**
 * Chooses the containers that a test run left behind. Both the name and a label must say so, and
 * the process that made it must be gone, so nothing else is ever chosen.
 *
 * @param all - All containers.
 * @param lives - Whether a process is still there.
 * @returns The names of those to remove.
 */
export function leftovers(
  all: readonly Found[],
  lives: (owner: number) => boolean,
): readonly string[] {
  return all
    .filter(({ name, marks }) => {
      const owner = /^lyen-test-(?<owner>\d+)-/u.exec(name)?.groups?.owner;
      const ours = marks.some((mark) => mark.startsWith(start) && name.startsWith(`${mark}-`));
      return owner !== undefined && ours && !lives(Number(owner));
    })
    .map(({ name }) => name);
}

async function sweep(): Promise<void> {
  const format = ['{{.Names}}', ...labels.map((name) => `{{.Label "${name}"}}`)].join('\t');
  const out = await docker(['ps', '--all', '--filter', `name=${start}`, '--format', format]);
  const all = out.split('\n').map((line): Found => {
    const [name = '', ...marks] = line.split('\t');
    return { name, marks };
  });
  const names = leftovers(all, alive);
  if (names.length > 0) {
    // Another test run may be removing them too.
    await Promise.allSettled([docker(['rm', '--force', '--volumes', ...names])]);
  }
}

// Waits for its input to end, which happens however this process ends. Looks twice, because Docker
// may be starting a container at that moment.
const script = `cat >/dev/null
prefix=$1
shift
for pause in 0 5; do
  sleep "$pause"
  for label in "$@"; do
    docker ps --all --quiet --filter "name=^/?$prefix-" --filter "label=$label" |
      xargs docker rm --force --volumes
  done
done`;

function watch(prefix: string): void {
  const args = ['-c', script, 'sh', prefix, ...labels];
  // In a group of its own, so that Ctrl+C does not end it too.
  const child = spawn('sh', args, { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
  child.unref();
  if (child.stdin instanceof Socket) {
    child.stdin.unref();
  }
}

const now: { prefix?: Promise<string> } = {};

async function begin(): Promise<string> {
  const prefix = `${start}${pid}`;
  watch(prefix);
  await sweep();
  return prefix;
}

/**
 * Makes sure that no container of this test run stays behind, also if it is cut off. Removes those
 * that earlier runs have left.
 *
 * @returns How the names of containers must begin, followed by a dash.
 */
export async function guard(): Promise<string> {
  now.prefix ??= begin();
  return now.prefix;
}
