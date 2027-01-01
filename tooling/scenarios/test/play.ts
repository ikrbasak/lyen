import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { text } from 'node:stream/consumers';
import { serve } from '@lyen/providers';
import type { Api, Script, Server } from '@lyen/providers';
import { onTestFinished } from 'vitest';

export type Job = {
  readonly do: 'run' | 'continue' | 'resume';
  readonly name: 'desk' | 'boss' | 'review';
  readonly id: string;
  readonly prompt?: string;
  readonly thread?: string;
  readonly answer?: unknown;
};

export type World = {
  readonly server: Server;
  /** Starts a process for a job, and waits until it ends. */
  readonly run: (job: Job) => Promise<unknown>;
  /** Starts one, and kills it once the provider has got so many requests. */
  readonly crash: (job: Job, requests: number) => Promise<void>;
  /** What the tools did, in all processes. */
  readonly done: () => readonly string[];
};

const main = path.join(import.meta.dirname, '../src/main.ts');

function launch(data: object): ChildProcess {
  const child = spawn(execPath, [main, JSON.stringify(data)], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  return child;
}

export async function world(api: Api, script: Script): Promise<World> {
  const folder = mkdtempSync(path.join(tmpdir(), 'lyen-'));
  const server = await serve(api, script);
  onTestFinished(async () => {
    await server.close();
    rmSync(folder, { recursive: true });
  });
  const file = path.join(folder, 'app.db');
  const base = { file, api, url: server.url };
  const res: World = {
    server,
    run: async (job) => {
      const { stdout } = launch({ ...base, ...job });
      const said: unknown = JSON.parse(stdout ? await text(stdout) : '');
      return said;
    },
    crash: async (job, requests) => {
      const child = launch({ ...base, ...job });
      await server.arrived(requests);
      child.kill('SIGKILL');
      await once(child, 'close');
    },
    done: () =>
      existsSync(`${file}.log`) ? readFileSync(`${file}.log`, 'utf8').trim().split('\n') : [],
  };
  return res;
}
