import { prompt } from '#src/agent/prompt';
import type { Turns } from '#src/agent/prompt';
import { ValidationError } from '#src/run/error';
import type { Line } from '#src/talk/types';
import type { Unit } from '#src/tool/exec';
import { parse } from '#src/tool/schema';

// Checks a message, which may come from outside without any types.
export async function read(tool: Unit, id: string, line: Line): Promise<Turns> {
  const { thread, user, prompt: content, author } = line;
  const messages = [{ role: 'user', id, content, ...(author && { author }) }];
  const input = await parse(prompt, { messages, thread, user }, tool.id);
  if (input.thread === undefined || input.thread === '') {
    throw new ValidationError(tool.id, [{ message: 'Expected a thread' }]);
  }
  if (typeof content !== 'string' && !Array.isArray(content)) {
    throw new ValidationError(tool.id, [{ message: 'Expected a text or a list of parts' }]);
  }
  // A caller without types can pass anything.
  const from: unknown = author?.id;
  if (author && (typeof from !== 'string' || from === '')) {
    throw new ValidationError(tool.id, [{ message: 'Expected an author with an id' }]);
  }
  return input;
}
