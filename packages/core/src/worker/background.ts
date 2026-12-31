import { NotFoundError } from '#src/run/error';
import type { AnswerOptions, ResultOptions } from '#src/options';
import type { Scope } from '#src/run/scope';
import type { Stream } from '#src/run/stream';
import type { Topic } from '#src/run/topic';
import type { Tracker } from '#src/run/track';
import { listen } from '#src/talk/listen';
import { say } from '#src/talk/say';
import type { LooseSay } from '#src/talk/say';
import type { Heard, Line, ListenOptions, Said, Talking } from '#src/talk/types';
import { again } from '#src/worker/again';
import type { LooseOptions } from '#src/worker/again';
import { control, reply } from '#src/worker/control';
import type { LooseQueue } from '#src/worker/control';
import { send } from '#src/worker/dispatch';
import type { LooseTrigger } from '#src/worker/dispatch';
import { follow } from '#src/worker/follow';
import type { Hub, LooseWork } from '#src/worker/hub';
import { schedules } from '#src/worker/plan';
import type { LooseCrons } from '#src/worker/plan';
import type { Peeked } from '#src/worker/peek';
import { peek, result } from '#src/worker/result';
import { work } from '#src/worker/worker';
import type { Worker } from '#src/worker/worker';

/** What an app does with saved runs and through workers, once its types no longer matter. */
export type Background = {
  readonly resume: (
    name: string,
    id: string,
    answer: unknown,
    opts?: LooseOptions,
  ) => Promise<unknown>;
  readonly continue: (name: string, id: string, opts?: LooseOptions) => Promise<unknown>;
  readonly restart: (
    name: string,
    id: string,
    opts: LooseOptions & { readonly from: string },
  ) => Promise<unknown>;
  readonly queue: (name: string, input: unknown, opts?: LooseQueue) => Promise<string>;
  readonly result: (name: string, id: string, opts?: ResultOptions) => Promise<unknown>;
  readonly peek: (name: string, id: string) => Promise<Peeked<unknown>>;
  readonly follow: (name: string, id: string, opts?: ResultOptions) => Stream<unknown>;
  readonly answer: (id: string, value: unknown, opts?: AnswerOptions) => Promise<void>;
  readonly say: (name: string, line: Line, opts?: LooseSay) => Promise<Said>;
  readonly listen: (name: string, talking: Talking, opts?: ListenOptions) => AsyncIterable<Heard>;
  readonly send: (topic: Topic, data: unknown) => Promise<string>;
  readonly on: (topic: Topic, trigger: LooseTrigger) => void;
  readonly crons: LooseCrons;
  readonly work: (opts?: LooseWork) => Worker;
} & Pick<Tracker, 'stop' | 'drop'>;

export function background(
  hub: Hub,
  active: Tracker,
  base: Pick<Scope, 'cache' | 'trace'>,
): Background {
  const res: Background = {
    resume: async (name, id, value, opts) =>
      again(hub, active, { name, id, answer: { value }, base }, opts),
    continue: async (name, id, opts) => again(hub, active, { name, id, base }, opts),
    restart: async (name, id, { from, ...opts }) =>
      again(hub, active, { name, id, from, base }, opts),
    crons: schedules(hub),
    queue: async (name, input, opts = {}) => hub.queue(name, input, opts),
    result: async (name, id, { signal } = {}) => result(hub, { name, id }, signal),
    peek: async (name, id) => peek(hub, { name, id }),
    follow: (name, id, { signal } = {}) => follow(hub, active, { name, id }, signal),
    answer: async (id, value, opts) => reply(hub, id, value, opts),
    say: async (name, line, opts = {}) => say(hub, name, line, opts),
    listen: (name, talking, opts = {}) => listen(hub, active.tape, name, { ...opts, ...talking }),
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
    ...control(hub, active),
  };
  return res;
}
