import type { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { kill } from 'node:process';
import { collector } from '#src/collect';
import type { Stop } from '#src/collect';
import type { Piece } from '#src/sandbox';

const cfg = { grace: 5000 } as const;

export type Task = {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  /** Gives it a group of its own, which ends as a whole. */
  readonly group?: boolean;
  /** Without it, the input stays open, and its end tells the program to stop. */
  readonly input?: Uint8Array | undefined;
  readonly timeout: number;
  readonly max: number;
  readonly signal?: AbortSignal | undefined;
  readonly output?: ((piece: Piece) => void) | undefined;
};

export type Done = {
  readonly code: number;
  readonly out: Buffer;
  readonly err: Buffer;
  readonly stopped: Stop | undefined;
  /** It did not end when it was told to. */
  readonly stuck: boolean;
};

function ignore(): void {
  // A program can end without reading its input.
}

// Ends every program of a group. They may be gone already.
function finish({ pid }: ChildProcessWithoutNullStreams): void {
  if (pid === undefined) {
    return;
  }
  try {
    kill(-pid, 'SIGKILL');
  } catch {
    // Nothing is left to end.
  }
}

type Brake = {
  readonly stop: (why: Stop) => void;
  readonly state: { stopped?: Stop; stuck: boolean };
  readonly release: () => void;
};

// Stops a program at its time, when the signal aborts, or when `stop` is called.
function brake(child: ChildProcessWithoutNullStreams, task: Task): Brake {
  const { group = false, input, timeout, signal } = task;
  const state: Brake['state'] = { stuck: false };
  const timers: NodeJS.Timeout[] = [];
  function force(): void {
    state.stuck = true;
    child.kill('SIGKILL');
    // What the program started may still hold them, and would keep this process waiting.
    child.stdout.destroy();
    child.stderr.destroy();
  }
  function stop(why: Stop): void {
    if (state.stopped) {
      return;
    }
    state.stopped = why;
    child.stdin.end();
    if (group) {
      finish(child);
    } else if (input) {
      child.kill('SIGKILL');
    }
    timers.push(setTimeout(force, cfg.grace));
  }
  function abort(): void {
    stop('abort');
  }
  timers.push(setTimeout(stop, timeout, 'time'));
  signal?.addEventListener('abort', abort, { once: true });
  function release(): void {
    for (const timer of timers) {
      clearTimeout(timer);
    }
    signal?.removeEventListener('abort', abort);
  }
  return { stop, state, release };
}

// Runs a program of this machine until it ends, or until a limit or the signal stops it.
export async function launch(task: Task): Promise<Done> {
  const { program, args, cwd, env, group = false, input, max, signal, output } = task;
  signal?.throwIfAborted();
  const child = spawn(program, args, { cwd, env, detached: group, stdio: 'pipe' });
  const ended = once(child, 'close');
  const { stop, state, release } = brake(child, task);
  const { take, all, check } = collector({ max, output, stop });
  child.stdin.on('error', ignore);
  child.stdout.on('data', (chunk: Buffer) => {
    take('out', chunk);
  });
  child.stderr.on('data', (chunk: Buffer) => {
    take('err', chunk);
  });
  if (group) {
    child.once('exit', () => {
      finish(child);
    });
  }
  if (input) {
    child.stdin.end(input);
  }
  try {
    await ended;
  } finally {
    release();
  }
  check();
  const { stopped, stuck } = state;
  return { code: child.exitCode ?? -1, out: all('out'), err: all('err'), stopped, stuck };
}
