import { createMemory } from '@lyen/core';
import { z } from 'zod';
import { db, model } from '#src/job';
import { agent, look, refund, workflow } from '#src/tools';

const memory = createMemory({ store: db.store });

export const desk = agent({
  id: 'desk',
  name: 'Desk',
  description: 'Helps customers',
  instructions: 'You are the desk.',
  model,
  memory,
  tools: { look, refund },
});
const clerk = agent({
  id: 'clerk',
  name: 'Clerk',
  description: 'Finds out things about orders',
  instructions: 'You are the clerk.',
  model,
  tools: { look },
});
export const boss = agent({
  id: 'boss',
  name: 'Boss',
  description: 'Decides',
  instructions: 'You are the boss.',
  model,
  tools: { clerk },
});
const fan = agent({
  id: 'fan',
  name: 'Fan',
  description: 'Says what is good',
  instructions: 'You are the fan.',
  model,
  tools: { look },
});
const critic = agent({
  id: 'critic',
  name: 'Critic',
  description: 'Says what is bad',
  instructions: 'You are the critic.',
  model,
  tools: { look },
});
const judge = agent({
  id: 'judge',
  name: 'Judge',
  description: 'Weighs two opinions',
  instructions: 'You are the judge.',
  model,
});
export const review = workflow({
  id: 'review',
  name: 'Review',
  description: 'Reviews an order',
  input: z.string(),
})
  .parallel({ fan, critic })
  .map(({ data }) => `${data.fan.text} ${data.critic.text}`)
  .step(judge)
  .map(({ data }) => data.text);
