import type { Archive, PastContent, PastRun, PastStep } from '@lyen/core';

export const minute = 60_000;

export type Kept = PastRun & PastContent;

export function run(id: string, began: number, more: Partial<Kept> = {}): Kept {
  return { id, name: 'chat', kind: 'agent', status: 'done', began, time: began + 10, ...more };
}

export function step(of: string, id: string, more: Partial<PastStep> = {}): PastStep {
  const time = { began: 100, time: 150 };
  return { id, run: of, name: 'gpt', kind: 'model', status: 'done', ...time, ...more };
}

export async function fill(own: Archive): Promise<void> {
  await own.save({
    runs: [
      run('a', 100, { user: 'ada', thread: 't1', tags: { plan: 'pro', "it's": '"%_' } }),
      run('b', 200, { user: 'bob', status: 'failed', error: 'No' }),
      run('c', 200, { name: 'report', kind: 'workflow', status: 'paused' }),
      run('d', minute + 300, { user: 'ada', thread: 't2', time: minute + 350 }),
    ],
    steps: [
      step('a', 's2', { parent: 's1', usage: { input: 10, output: 5, cost: 0.5 } }),
      step('a', 's1', { name: 'chat', kind: 'agent', began: 90, time: 160 }),
      step('a', 's3', { began: 155, time: 156, usage: { input: 1, output: 2 } }),
      step('b', 's4', { status: 'failed', error: 'No' }),
      step('d', 's5', { name: 'claude', usage: { input: 3, output: 4, cost: 0.25 } }),
    ],
  });
}
