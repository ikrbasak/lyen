import type { Logger } from '@lyen/core';
import { pino } from 'pino';

export const log: Logger = pino({ enabled: false });
