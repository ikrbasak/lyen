import { setTimeout } from 'node:timers/promises';
import { pino } from 'pino';
import { order, payment } from '#src/flows';
import { paid, start } from '#src/kit';

const moment = 500;

const app = start({
  workflows: { order, payment },
  deps: {
    stock: new Map([
      ['lamp', 1],
      ['desk', 0],
    ]),
    mail: {
      send: async (to, text) => {
        console.log(`Mail to ${to}: ${text}`);
      },
    },
  },
  log: pino({ level: 'warn' }),
});

const customer = 'ada@shop.example';
console.log(await app.run('order', { customer, items: [{ item: 'lamp', count: 1 }] }));
console.log(await app.run('order', { customer, items: [{ item: 'desk', count: 1 }] }));

// A worker hands out events and runs what is queued. It can be in another process.
const worker = app.work();
const id = await app.queue('payment', { order: '7', customer });
// Only events that are sent after the wait began count, so give the run a moment to get there.
await setTimeout(moment);
await app.send(paid, { order: '7', total: 1 });
await app.result('payment', id);
await worker.stop();
