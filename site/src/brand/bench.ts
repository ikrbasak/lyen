// Runs the real `@lyen/core` in the browser of the reader, in a thread of its own, so that the page
// keeps moving. The numbers are theirs and not those of a fast machine somewhere.
import { createKit } from '@lyen/core';
import type { Logger } from '@lyen/core';
import { z } from 'zod';

const cfg = {
  left: 3,
  warm: 300,
  round: 200,
  rounds: 5,
  batch: 20,
  middle: 2,
} as const;

type Deps = { stock: { count(id: string): number } };

function skip(): void {
  // Nobody reads a log here.
}
const log: Logger = { debug: skip, info: skip, warn: skip, error: skip, child: () => log };

const { tool, workflow, start } = createKit<Deps>();
const count = tool({
  id: 'count',
  name: 'Count',
  description: 'Counts what is left',
  input: z.object({ id: z.string() }),
  needs: ['stock'],
  run: async ({ input, deps }) => ({ left: deps.stock.count(input.id) }),
});
const say = tool({
  id: 'say',
  name: 'Say',
  description: 'Says how many are left',
  input: z.object({ left: z.number() }),
  needs: [],
  run: async ({ input }) => `${input.left} left`,
});
const check = workflow({
  id: 'check',
  name: 'Check',
  description: 'Says what is left of a thing',
  input: z.object({ id: z.string() }),
})
  .step(count)
  .map(({ data }) => ({ left: data.left - 1 }))
  .step(say);
const app = start({ workflows: { check }, deps: { stock: { count: () => cfg.left } }, log });

// How long one run takes, in milliseconds.
async function round(time: number): Promise<number> {
  const from = performance.now();
  let runs = 0;
  while (performance.now() - from < time) {
    for (let index = 0; index < cfg.batch; index += 1) {
      await app.run('check', { id: 'cup' });
    }
    runs += cfg.batch;
  }
  return (performance.now() - from) / runs;
}

await round(cfg.warm);
const all: number[] = [];
for (let index = 0; index < cfg.rounds; index += 1) {
  all.push(await round(cfg.round));
}
const answer = await app.run('check', { id: 'cup' });
postMessage({ time: all.toSorted((one, two) => one - two)[cfg.middle], answer });
