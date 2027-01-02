import type { Guard } from '@lyen/core';
import { onTestFinished, vi } from 'vitest';
import type { CallPart } from '#src/index';
import type { Phone } from '#test/phone';

// Lets a test decide how long the sound has played.
export function clock(): { at: number } {
  const time = { at: 1000 };
  function read(): number {
    return time.at;
  }
  const spy = vi.spyOn(performance, 'now').mockImplementation(read);
  onTestFinished(() => {
    spy.mockRestore();
  });
  return time;
}

export function kinds({ parts }: Phone): readonly string[] {
  return parts.map(({ type }) => type);
}

// The id of the run that waits for a person.
export function paused({ parts }: Pick<Phone, 'parts'>): string {
  return parts.map((part) => (part.type === 'paused' ? part.run : '')).join('');
}

export function guard(
  more: Pick<Guard<object, never>, 'on' | 'check'> & Partial<Guard<object, never>>,
): Guard<object, never> {
  return { id: 'g', name: 'G', description: 'Checks', needs: [], ...more };
}

// The sound that was given.
export function sounds({
  parts,
}: Pick<Phone, 'parts'>): readonly Extract<CallPart, { readonly type: 'sound' }>[] {
  return parts.flatMap((part) => (part.type === 'sound' ? [part] : []));
}

// What the person said, as the conversation has it.
export async function asked({ memory }: Phone): Promise<string> {
  const messages = await memory.read('t');
  return messages
    .flatMap(({ role, content }) =>
      role === 'user' && typeof content === 'string' ? [content] : [],
    )
    .join(' ');
}
