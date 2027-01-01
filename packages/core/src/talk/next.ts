import { newid } from '#src/run/id';
import { BusyError } from '#src/run/error';
import { turnof } from '#src/run/progress';
import type { Row } from '#src/run/record';
import type { Store } from '#src/service/store';
import { remove, waiting } from '#src/talk/box';
import type { Slip } from '#src/talk/box';
import { channel } from '#src/talk/mail';
import { alive, begin, begun, claim, latest, slipof } from '#src/talk/turn';
import type { Turn } from '#src/talk/turn';
import { create } from '#src/worker/control';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';
import { announce } from '#src/worker/watch';

type Place = Pick<Hub, 'store' | 'saved'>;

// Whether a run is active, or was meant to be when its process ended.
async function busy({ store, saved }: Place, thread: string, turn: Turn): Promise<boolean> {
  const row = await saved.peek(turn.run);
  if (row) {
    return alive(row);
  }
  return !(await begun(store, thread, turn)) && (await slipof(store, turn)) !== undefined;
}

async function launch(hub: Hub, thread: string, run: string, slip: Slip): Promise<Row> {
  const { name, input, context, tags, who, from } = slip;
  const until = Math.max(from, Date.now());
  const row = create({ id: run, name, input, context, tags, talk: { thread, who } });
  await hub.jobs.add(row, until);
  await Promise.all([ring(hub), announce(hub, channel(thread))]);
  return row;
}

/**
 * Starts a run for the first message that waits, unless one is active.
 *
 * @param hub - The app.
 * @param thread - The conversation.
 * @returns The run that is active, if there is one.
 */
export async function advance(hub: Hub, thread: string): Promise<Row | undefined> {
  const { store, saved } = hub;
  for (;;) {
    const turn = await latest(store, thread);
    const row = turn && (await saved.peek(turn.run));
    if (row && alive(row)) {
      if (row.status === 'queued') {
        // Whoever saved it may have ended before it was in the queue.
        await hub.jobs.add(row, row.until ?? Date.now());
        await ring(hub);
      }
      return row;
    }
    if (turn && !row && !(await begun(store, thread, turn))) {
      const slip = await slipof(store, turn);
      if (slip) {
        return launch(hub, thread, turn.run, slip);
      }
    }
    const [next] = await waiting(store, thread);
    if (!next) {
      return undefined;
    }
    const run = newid();
    if (await claim(store, thread, turn, { run, key: next.key })) {
      return launch(hub, thread, run, next);
    }
  }
}

/**
 * Lets the conversation go on after a run has ended.
 *
 * @param hub - The app.
 * @param thread - The conversation.
 * @param id - The run.
 * @param row - What is left of it.
 */
export async function over(
  hub: Hub,
  thread: string,
  id: string,
  row: Row | undefined,
): Promise<void> {
  const { store } = hub;
  const turn = await latest(store, thread);
  // Its message is not for another run, even if it was dropped before it began.
  if (turn?.run === id && !(await begin(store, thread, turn, row?.from ?? turnof()))) {
    const slip = await slipof(store, turn);
    await (slip && remove(store, thread, slip));
  }
  await advance(hub, thread);
  await announce(hub, channel(thread));
}

// Notes that a worker begins a run. Returns false if another run has taken its place.
export async function enter(store: Store, { id, job, from }: Row): Promise<boolean> {
  if (!job?.talk) {
    return true;
  }
  const { thread } = job.talk;
  const turn = await latest(store, thread);
  return turn?.run === id && begin(store, thread, turn, from);
}

// Makes a run the active one of its conversation, before this process goes on with it.
export async function reenter({ store, saved }: Place, row: Row): Promise<void> {
  const { id, from, job } = row;
  if (!job?.talk) {
    return;
  }
  const { thread } = job.talk;
  const turn = await latest(store, thread);
  if (turn && turn.run !== id && (await busy({ store, saved }, thread, turn))) {
    throw new BusyError(turn.run);
  }
  const own = turn?.run === id ? turn : await claim(store, thread, turn, { run: id });
  if (!own || !(await begin(store, thread, own, from))) {
    throw new BusyError(id);
  }
  if (!alive(row)) {
    // From now on, others see that it is active.
    await saved.write({ ...row, status: 'running', time: Date.now() });
  }
}
