import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { Readable } from 'node:stream';
import { json } from 'node:stream/consumers';
import { history, respond } from '@lyen/ai-sdk';
import { z } from 'zod';
import { app } from '#src/app';

const status = { invalid: 400 } as const;

const body = z.object({ id: z.string(), messages: z.array(z.unknown()) });

/**
 * Answers what `useChat` of the AI SDK sends. In an app, sign the person in first, and check that
 * the conversation belongs to them.
 *
 * @param data - The body of the request.
 * @returns A stream that `useChat` reads.
 */
function answer(data: unknown): Response {
  const { id, messages } = body.parse(data);
  // The agent has a memory, so it only needs the last message.
  const last = history(messages.slice(-1));
  return respond(app.stream('chat', { messages: last, thread: id }));
}

// Any server will do. This one is part of Node.
export const server: Server = createServer((req, res) => {
  void (async (): Promise<void> => {
    try {
      const found = answer(await json(req));
      res.writeHead(found.status, Object.fromEntries(found.headers));
      Readable.fromWeb(found.body ?? new ReadableStream()).pipe(res);
    } catch {
      res.writeHead(status.invalid).end();
    }
  })();
});
