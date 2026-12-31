import { NotFoundError } from '#src/run/error';
import type { Topic } from '#src/run/topic';
import { reply } from '#src/worker/control';
import type { LooseQueue } from '#src/worker/control';
import { send } from '#src/worker/dispatch';
import type { LooseTrigger } from '#src/worker/dispatch';
import type { Hub, LooseWork } from '#src/worker/hub';
import { work } from '#src/worker/worker';
import type { Worker } from '#src/worker/worker';

/** What an app does through workers, once its types no longer matter. */
export type Background = {
  readonly queue: (name: string, input: unknown, opts?: LooseQueue) => Promise<string>;
  readonly answer: (id: string, value: unknown) => Promise<void>;
  readonly send: (topic: Topic, data: unknown) => Promise<string>;
  readonly on: (topic: Topic, trigger: LooseTrigger) => void;
  readonly work: (opts?: LooseWork) => Worker;
};

export function background(hub: Hub): Background {
  const res: Background = {
    queue: async (name, input, opts = {}) => hub.queue(name, input, opts),
    answer: async (id, value) => reply(hub, id, value),
    send: async (topic, data) => send(hub, topic, data),
    on: (topic, trigger) => {
      const { id, run } = trigger;
      if (hub.triggers.has(id)) {
        throw new Error(`Two triggers have the id "${id}"`);
      }
      if (!hub.has(run)) {
        throw new NotFoundError('tool', run);
      }
      hub.triggers.set(id, { topic, on: trigger });
    },
    work: (opts = {}) => work(hub, opts),
  };
  return res;
}
