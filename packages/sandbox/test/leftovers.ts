import { spawn } from 'node:child_process';
import { Socket } from 'node:net';
import { kill, pid } from 'node:process';
import { ask } from '#test/boxes';

// The label of every sandbox. Its value is how the name of the container begins.
const label = 'dev.lyen.sandbox';
const start = 'lyen-test-';

function alive(owner: number): boolean {
  try {
    return kill(owner, 0);
  } catch (error) {
    // It is there, but belongs to someone else.
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** A container, with its name and the value of its label. */
export type Found = { readonly name: string; readonly mark: string };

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
    .filter(({ name, mark }) => {
      const owner = /^lyen-test-(?<owner>\d+)-/u.exec(name)?.groups?.owner;
      const known = mark.startsWith(start) && name.startsWith(`${mark}-`);
      return owner !== undefined && known && !lives(Number(owner));
    })
    .map(({ name }) => name);
}

async function sweep(): Promise<void> {
  const format = `{{.Names}}\t{{.Label "${label}"}}`;
  const out = await ask('ps', '--all', '--filter', `name=${start}`, '--format', format);
  const all = out.split('\n').map((line): Found => {
    const [name = '', mark = ''] = line.split('\t');
    return { name, mark };
  });
  const names = leftovers(all, alive);
  if (names.length > 0) {
    // Another test run may be removing them too.
    await Promise.allSettled([ask('rm', '--force', '--volumes', ...names)]);
  }
}

// Waits for its input to end, which happens however this process ends. Looks twice, because Docker
// may be starting a container at that moment.
const script = `cat >/dev/null
prefix=$1
label=$2
for pause in 0 5; do
  sleep "$pause"
  docker ps --all --quiet --filter "name=^/?$prefix-" --filter "label=$label" |
    xargs docker rm --force --volumes
done`;

function watch(prefix: string): void {
  const args = ['-c', script, 'sh', prefix, label];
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
