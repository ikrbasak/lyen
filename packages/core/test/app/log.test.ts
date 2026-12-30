import { pino } from 'pino';
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createKit } from '#src/index';

const { tool, start } = createKit<Record<never, never>>();

describe('logging with Pino', () => {
  test('lines carry the tool and the run, and errors keep their stack', async () => {
    const lines: unknown[] = [];
    const log = pino(
      { level: 'debug', timestamp: false },
      {
        write: (line: string) => {
          lines.push(JSON.parse(line));
        },
      },
    );
    const fail = tool({
      id: 'fail',
      name: 'fail',
      description: 'fail',
      input: z.string(),
      needs: [],
      run: async (ctx) => {
        ctx.log.info({ step: 1 }, 'Working');
        ctx.log.info('Plain');
        throw new Error('down');
      },
    });
    const app = start({ tools: { fail }, log });

    await expect(app.run('fail', '', { id: 'one' })).rejects.toThrow('down');

    const own = { tool: 'fail', run: 'one' };

    expect(lines).toMatchObject([
      { level: 20, ...own, msg: 'Tool started' },
      { level: 30, ...own, step: 1, msg: 'Working' },
      { level: 30, ...own, msg: 'Plain' },
      { level: 50, ...own, err: { type: 'Error', message: 'down' }, msg: 'Tool failed' },
    ]);
    expect(JSON.stringify(lines.at(-1))).toContain('log.test.ts');
  });
});
