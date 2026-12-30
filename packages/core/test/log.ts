import { pino } from 'pino';
import type { Logger } from '#src/index';

// A real logger that writes nothing.
export const log: Logger = pino({ enabled: false });
