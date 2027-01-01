import { openai } from '@ai-sdk/openai';
import { adapt } from '@lyen/ai-sdk';
import { pino } from 'pino';
import { agent, start, time, user } from '#src/tools';

const greeter = agent({
  id: 'greeter',
  name: 'Greeter',
  description: 'Greets users',
  // The key comes from `OPENAI_API_KEY`. Any other provider of the AI SDK works too.
  model: adapt(openai('gpt-6.2-sol')),
  instructions: 'Greet the user by name, as it fits the time of the day. Say which plan they have.',
  tools: { user, time },
});

// No tool needs `mail`, so `start` does not ask for it.
const app = start({
  agents: { greeter },
  deps: {
    db: new Map([['1', { name: 'Ada', plan: 'pro' }]]),
    clock: { now: () => new Date() },
  },
  log: pino({ level: 'warn' }),
});

const { text, usage } = await app.run('greeter', 'I am user 1');
console.log(text);
console.log(`${usage.input} tokens in, ${usage.output} out`);
