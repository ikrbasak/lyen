import { callsof } from '#src/agent/calls';
import { isstate } from '#src/agent/crew';
import { idsof } from '#src/agent/heard';
import type { State } from '#src/agent/job';
import { BusyError } from '#src/run/error';
import type { Row } from '#src/run/record';
import { wait } from '#src/run/scope';
import { automatic } from '#src/run/topic';
import { look } from '#src/talk/box';
import { isgate } from '#src/tool/exec';
import { ring } from '#src/worker/hub';
import type { Hub } from '#src/worker/hub';

const cfg = { tries: 20, delay: 50 } as const;

type Place = Pick<Hub, 'store' | 'saved'>;

// Where the agent of a run stands, unless a person must approve the run first.
function agentof(state: unknown): State | undefined {
  const inner = isgate(state) ? state.state : state;
  return isstate(inner) ? inner : undefined;
}

// Whether a paused run has a message to read. One may have to wait for an answer or a sleep.
export async function wanted({ store, saved }: Place, { id, job }: Row): Promise<boolean> {
  const run = job?.talk && (await saved.read(id));
  const state = agentof(run?.state);
  if (!job?.talk || !run || !state) {
    return false;
  }
  const { list, cut } = await look(store, job.talk, idsof(run.input, state.messages));
  // An open call has to end first, unless the message interrupts it.
  return cut || (list.length > 0 && callsof(state.messages).length === 0);
}

// Makes a paused run look for messages.
export async function wake(hub: Hub, id: string): Promise<void> {
  const { saved, jobs } = hub;
  const { signal } = new AbortController();
  for (let tries = 0; tries < cfg.tries; tries += 1) {
    const row = await saved.peek(id);
    if (row?.status !== 'paused' || !(await wanted(hub, row))) {
      return;
    }
    try {
      // The queue looks for messages itself when it sees a paused run.
      await jobs.hold(id, async () => saved.peek(id));
      await ring(hub);
      return;
    } catch (error) {
      if (!(error instanceof BusyError)) {
        throw error;
      }
      await wait(cfg.delay, signal);
    }
  }
}

// What a run asks a person, if it still does.
export async function asked(
  { saved }: Place,
  id: string,
): Promise<{ readonly question: unknown } | undefined> {
  const row = await saved.peek(id);
  const waits = row?.status === 'paused' && !automatic(row.question);
  return waits ? { question: row.question } : undefined;
}
