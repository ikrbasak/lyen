import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { SuspendedError } from '@lyen/core';
import { pino } from 'pino';
import { agent, start } from '#src/kit';
import { list, refund } from '#src/tools';

const support = agent({
  id: 'support',
  name: 'Support',
  description: 'Helps customers with their orders',
  // The key comes from `OPENAI_API_KEY`.
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Help the customer. Look at the orders before you promise anything.',
  tools: { list, refund },
});

const app = start({
  agents: { support },
  deps: {
    orders: new Map([
      ['7', { id: '7', user: 'ada', total: 240 }],
      ['8', { id: '8', user: 'bob', total: 20 }],
    ]),
    bank: {
      refund: async (order, total) => {
        console.log(`The bank pays back $${total} for order ${order}`);
      },
    },
  },
  // It differs for each run, so it is passed with the run and not here.
  context: ['session'],
  log: pino({ level: 'warn' }),
});

const context = { session: { user: 'ada' } };

try {
  const { text } = await app.run('support', 'Please pay back my order 7', { context });
  console.log(text);
} catch (error) {
  if (!(error instanceof SuspendedError)) {
    throw error;
  }
  // The run is saved, and nothing waits. In an app, this is where you show two buttons.
  console.log('A person is asked:', JSON.stringify(error.question));
  const { text } = await app.resume('support', error.id, true, { context });
  console.log(text);
}
