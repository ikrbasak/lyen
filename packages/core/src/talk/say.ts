import { prompt } from '#src/agent/prompt';
import type { Turns } from '#src/agent/prompt';
import { hash } from '#src/agent/stable';
import { ValidationError } from '#src/run/error';
import type { Row } from '#src/run/record';
import { post } from '#src/talk/box';
import { channel } from '#src/talk/mail';
import { advance } from '#src/talk/next';
import { owned } from '#src/talk/owner';
import type { Line, Said, SayOptions } from '#src/talk/types';
import { asked, wake } from '#src/talk/wake';
import type { Bag, Unit } from '#src/tool/exec';
import { parse } from '#src/tool/schema';
import type { Hub } from '#src/worker/hub';
import { announce } from '#src/worker/watch';

/** The options of `app.say`, once their types no longer matter. */
export type LooseSay = { readonly context?: Bag } & SayOptions;

// What a caller learns about the run that is active.
async function told(hub: Hub, id: string, run: Row): Promise<Said> {
  if (run.status !== 'paused') {
    return { id, run: run.id };
  }
  await wake(hub, run.id);
  return { id, run: run.id, ...(await asked(hub, run.id)) };
}

// Checks a message, which may come from outside without any types.
async function read(tool: Unit, id: string, line: Line): Promise<Turns> {
  const { thread, user, prompt: content } = line;
  const messages = [{ role: 'user', id, content }];
  const input = await parse(prompt, { messages, thread, user }, tool.id);
  if (input.thread === undefined || input.thread === '') {
    throw new ValidationError(tool.id, [{ message: 'Expected a thread' }]);
  }
  if (typeof content !== 'string' && !Array.isArray(content)) {
    throw new ValidationError(tool.id, [{ message: 'Expected a text or a list of parts' }]);
  }
  return input;
}

// Saves a message, and has a run read it.
export async function say(
  hub: Hub,
  name: string,
  line: Line,
  { id: own, busy = 'join', delay = 0, context }: LooseSay,
): Promise<Said> {
  const { thread, user } = line;
  const id = own ?? crypto.randomUUID();
  const input = await read(hub.tool(name), id, line);
  await owned(hub, name, line);
  const who = await hash({ name, user, context });
  const from = Date.now() + delay;
  const note = { id, own: own !== undefined, who, name, input, context, busy, from };
  await post(hub.store, thread, note);
  const run = await advance(hub, thread);
  if (!run) {
    return { id };
  }
  // A run at work looks at once, in case it is to be interrupted.
  void announce(hub, channel(thread));
  return told(hub, id, run);
}
