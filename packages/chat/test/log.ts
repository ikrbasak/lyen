import { pino } from 'pino';
import type { Logger } from '@lyen/core';

// A real logger that writes nothing.
export const log: Logger = pino({ enabled: false });

// A real logger whose lines a test can read.
export function recorder(): { readonly log: Logger; readonly lines: readonly string[] } {
  const lines: string[] = [];
  return {
    lines,
    log: pino(
      { level: 'debug' },
      {
        write: (line: string): void => {
          lines.push(line);
        },
      },
    ),
  };
}
