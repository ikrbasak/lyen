import { ValidationError } from '@lyen/core';
import { pino } from 'pino';
import { greet, start, user } from '#src/tools';

// No tool needs `mail`, so `start` does not ask for it.
const app = start({
  log: pino({ level: 'warn' }),
  tools: { user, greet },
  deps: {
    db: new Map([['1', { name: 'Ada' }]]),
    clock: { now: () => new Date('2026-01-01T09:00:00Z') },
  },
});

const found = await app.run('user', { id: '1' });
console.log(await app.run('greet', { name: found?.name ?? 'stranger' }));

try {
  await app.run('greet', { name: ' ' });
} catch (error) {
  if (!(error instanceof ValidationError)) {
    throw error;
  }
  console.log(error.message);
}
