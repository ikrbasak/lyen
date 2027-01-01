import { createKit } from '@lyen/core';
import type { App } from '@lyen/core';
import { sqlite } from '@lyen/sqlite';
import { pino } from 'pino';
import { z } from 'zod';

const { start, tool } = createKit<{ print(text: string): void }>();

const report = tool({
  id: 'report',
  name: 'Report',
  description: 'Writes a report in three steps',
  input: z.object({ crash: z.string() }),
  needs: ['print'],
  run: async ({ input, deps, step }) => {
    for (const part of ['numbers', 'charts', 'text']) {
      // A finished step is saved, and not done again.
      const first = await step(async () => {
        deps.print(`writes the ${part}`);
        return process.pid;
      });
      // Only the process that did the step dies after it.
      if (part === input.crash && first === process.pid) {
        deps.print('is killed');
        process.kill(process.pid, 'SIGKILL');
      }
    }
    return 'The report is ready';
  },
});

/**
 * Starts the app on a file that several processes share.
 *
 * @param file - The path of the database.
 * @param name - What this process calls itself.
 * @returns The app and its database.
 */
export function open(
  file: string,
  name: string,
): { app: App<{ report: typeof report }>; db: ReturnType<typeof sqlite> } {
  const db = sqlite(file);
  const app = start({
    tools: { report },
    deps: {
      print: (text) => {
        console.log(`Process ${name} ${text}`);
      },
    },
    store: db.store,
    log: pino({ level: 'error' }),
  });
  return { app, db };
}
