import { newid } from '#src/run/id';
import { hash } from '#src/agent/stable';
import type { Row } from '#src/run/record';
import { post } from '#src/talk/box';
import { read } from '#src/talk/line';
import { channel } from '#src/talk/mail';
import { advance } from '#src/talk/next';
import { owned } from '#src/talk/owner';
import type { Line, Said, SayOptions } from '#src/talk/types';
import { asked, wake } from '#src/talk/wake';
import type { Bag } from '#src/tool/exec';
import type { Hub } from '#src/worker/hub';
import { announce } from '#src/worker/watch';

/** The options of `app.say`, once the types no longer matter. */
export type LooseSay = { readonly context?: Bag } & SayOptions;

// What a caller learns about the run that is active.
async function told(hub: Hub, id: string, run: Row): Promise<Said> {
  if (run.status !== 'paused') {
    return { id, run: run.id };
  }
  await wake(hub, run.id);
  return { id, run: run.id, ...(await asked(hub, run.id)) };
}

// Saves a message, and has a run read it.
export async function say(
  hub: Hub,
  name: string,
  line: Line,
  { id: own, busy = 'join', delay = 0, context, tags }: LooseSay,
): Promise<Said> {
  const { thread, user } = line;
  const id = own ?? newid();
  const input = await read(hub.tool(name), id, line);
  await owned(hub, name, line);
  const who = await hash({ name, user, context });
  const from = Date.now() + delay;
  const note = {
    id,
    own: own !== undefined,
    who,
    name,
    input,
    context,
    busy,
    from,
    ...(tags && { tags }),
  };
  await post(hub.store, thread, note);
  const run = await advance(hub, thread);
  if (!run) {
    return { id };
  }
  // A run at work looks at once, in case it is to be interrupted.
  void announce(hub, channel(thread));
  return told(hub, id, run);
}
