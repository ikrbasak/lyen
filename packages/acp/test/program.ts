import { createKit, createMemory, createStore, mockModel } from '@lyen/core';
import { destination, pino } from 'pino';
import { createServer } from '#src/index';

// A program as an editor starts it.
const { agent, start } = createKit();
const store = createStore();
const memory = createMemory({ store });
const log = pino(destination(2));
const coder = agent({
  id: 'coder',
  name: 'Coder',
  description: 'Writes code',
  instructions: 'Help.',
  model: mockModel(['Hello from a program']),
  memory,
});
const app = start({ agents: { coder }, deps: {}, store, log });
const server = createServer(app, 'coder', {
  id: 'desk',
  name: 'Desk',
  description: 'Works on code',
  store,
  memory,
  log,
});

export async function main(): Promise<void> {
  const worker = app.work();
  await server.serve({ input: process.stdin, output: process.stdout });
  await worker.stop();
}
