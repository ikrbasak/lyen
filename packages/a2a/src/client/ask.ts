import type { Schema } from '@lyen/core';
import type { Answer, Question } from '#src/client/options';
import { dataof, textof } from '#src/client/result';
import type { Snap } from '#src/client/track';
import { isdata } from '#src/data';
import { partof } from '#src/wire';
import type { Content } from '#src/wire';

// Takes everything, because an answer that does not fit is asked for again instead of failing the
// run.
export const anything: Schema = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) => ({ value }),
    jsonSchema: { input: () => ({}), output: () => ({}) },
  },
};

export function questionof(agent: string, snap: Snap, problem?: string): Question {
  const { state, task = '', said } = snap;
  const auth = state === 'auth';
  const usual = auth ? 'The agent waits until you have signed in or approved' : 'The agent asks';
  return {
    type: 'a2a',
    agent,
    task,
    state: auth ? 'auth' : 'input',
    text: textof(said) || usual,
    ...dataof(said),
    ...(problem !== undefined && { problem }),
  };
}

function isanswer(value: unknown): value is Answer {
  if (typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  return (
    isdata(value) &&
    (value.data !== undefined || typeof value.text === 'string') &&
    ['string', 'undefined'].includes(typeof value.text)
  );
}

function contentof(answer: Answer): readonly Content[] {
  if (typeof answer === 'boolean') {
    return [{ type: 'text', text: answer ? 'yes' : 'no' }];
  }
  if (typeof answer === 'string') {
    return [{ type: 'text', text: answer }];
  }
  const { text, data } = answer;
  return [
    ...(text === undefined ? [] : [{ type: 'text', text } as const]),
    ...(data === undefined ? [] : [{ type: 'data', data } as const]),
  ];
}

/** What to do with an answer. */
export type Move =
  | { readonly do: 'send'; readonly parts: readonly unknown[] }
  | { readonly do: 'look' | 'cancel' }
  | { readonly do: 'ask'; readonly problem: string };

export function moveof({ state }: Snap, value: unknown): Move {
  if (state === 'auth') {
    if (typeof value !== 'boolean') {
      return { do: 'ask', problem: 'Answer with true once it is done, or with false to give up' };
    }
    return { do: value ? 'look' : 'cancel' };
  }
  if (!isanswer(value)) {
    return { do: 'ask', problem: 'Answer with a text, true, false, or { text, data }' };
  }
  return { do: 'send', parts: contentof(value).map((block) => partof(block)) };
}
