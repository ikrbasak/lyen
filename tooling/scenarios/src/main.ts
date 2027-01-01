import { stdout } from 'node:process';
import { SuspendedError } from '@lyen/core';
import { pino } from 'pino';
import { z } from 'zod';
import { boss, desk, review } from '#src/agents';
import { db, job } from '#src/job';
import { start } from '#src/tools';

// One process of the app. It does one thing, says how it ended, and is gone.

const app = start({
  agents: { desk, boss },
  workflows: { review },
  store: db.store,
  log: pino({ enabled: false }),
});
const { id, name, prompt, thread } = job;

async function work(): Promise<unknown> {
  if (job.do === 'continue') {
    return app.continue(name, id);
  }
  if (job.do === 'resume') {
    return app.resume(name, id, job.answer);
  }
  return name === 'review'
    ? app.run(name, prompt, { id })
    : app.run(name, { prompt, ...(thread !== undefined && { thread }) }, { id });
}

async function told(): Promise<unknown> {
  try {
    const res = await work();
    return { text: typeof res === 'string' ? res : z.object({ text: z.string() }).parse(res).text };
  } catch (error) {
    return error instanceof SuspendedError
      ? { question: error.question }
      : { error: String(error) };
  }
}

stdout.write(JSON.stringify(await told()));
db.close();
