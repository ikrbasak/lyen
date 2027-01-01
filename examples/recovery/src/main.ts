import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { open } from '#src/app';

const folder = await mkdtemp(path.join(tmpdir(), 'lyen-'));
const file = path.join(folder, 'app.db');

function work(name: string): ChildProcess {
  const worker = path.join(import.meta.dirname, 'worker.ts');
  return spawn(process.execPath, [worker, file, name], { stdio: 'inherit' });
}

const { app, db } = open(file, 'main');
const id = await app.queue('report', { crash: 'charts' });
await once(work('one'), 'exit');

const second = work('two');
console.log(await app.result('report', id));
second.kill();
db.close();
await rm(folder, { recursive: true });
