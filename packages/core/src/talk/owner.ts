import type { Threads } from '#src/memory/threads';
import { NotFoundError } from '#src/run/error';
import { slips } from '#src/talk/box';
import { latest } from '#src/talk/turn';
import type { Talking } from '#src/talk/types';
import type { Unit } from '#src/tool/exec';
import type { Part } from '#src/tool/tool';
import type { Hub } from '#src/worker/hub';

function threadsof(tool: Unit): Pick<Threads, 'get' | 'turns'> {
  const { id, memory }: Part = tool;
  if (!memory?.threads) {
    throw new Error(`Agent "${id}" needs a memory with \`threads\` to hold a conversation`);
  }
  return memory.threads;
}

function userof(input: unknown): unknown {
  return typeof input === 'object' && input !== null && 'user' in input ? input.user : undefined;
}

// Checks that a conversation is new or belongs to this user, and returns where its turns are.
export async function owned(
  hub: Hub,
  name: string,
  { thread, user }: Talking,
): Promise<Pick<Threads, 'get' | 'turns'>> {
  const { store, saved } = hub;
  const threads = threadsof(hub.tool(name));
  const info = await threads.get(thread);
  let owner: unknown = info?.user;
  if (!info) {
    // Its first run has not ended yet, or has not begun.
    const turn = await latest(store, thread);
    const row = turn && (await saved.peek(turn.run));
    const [first] = row ? [] : await slips(store, thread);
    owner = userof(row?.input ?? first?.input);
  }
  if (owner !== undefined && owner !== user) {
    throw new NotFoundError('thread', thread);
  }
  return threads;
}
