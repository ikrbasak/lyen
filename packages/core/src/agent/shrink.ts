import type { Message, ResultBlock } from '#src/agent/message';
import { total, weight } from '#src/agent/weight';
import { loader } from '#src/agent/skill';

const cfg = {
  /** Shorter results stay as they are, in letters. */
  least: 1000,
  /** How much of a result its note shows. */
  start: 200,
  /** How far one round shrinks, and what it must at least save, as parts of the limit. */
  part: { low: 0.5, gain: 0.125 },
} as const;

/** The name of the tool that reads a shortened result again. */
export const reread = 'reread';

export function written(data: unknown): string {
  return typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
}

// The same result always gives the same note, so that providers can cache it.
function note(id: string, data: unknown): string | undefined {
  const text = written(data);
  return text.length < cfg.least
    ? undefined
    : `[Shortened to save space. Call \`${reread}\` with call ${JSON.stringify(id)} to read all ${text.length} characters. It began with: ${JSON.stringify(text.slice(0, cfg.start).toWellFormed())}]`;
}

/** The results of background calls, as the agent reads them. */
type Late = { readonly call: string; readonly failed: boolean; readonly result?: unknown };

function islate(value: unknown): value is Late {
  return typeof value === 'object' && value !== null && 'call' in value && 'failed' in value;
}

type News = { readonly head: string; readonly list: readonly Late[] };

export function news(message: Message): News | undefined {
  if (message.role !== 'user' || message.from !== 'task' || typeof message.content !== 'string') {
    return undefined;
  }
  const { content } = message;
  const at = content.indexOf('\n') + 1;
  try {
    const list: unknown = JSON.parse(content.slice(at));
    return Array.isArray(list) && list.every((part) => islate(part))
      ? { head: content.slice(0, at), list }
      : undefined;
  } catch {
    return undefined;
  }
}

function shorten(block: ResultBlock): ResultBlock {
  // An agent cannot do without the skill it has loaded.
  const data = block.failed || block.name === loader ? undefined : note(block.id, block.data);
  return data === undefined ? block : { ...block, data };
}

const notes = new WeakMap<Message, Message>();

// The message with notes instead of its long results.
function small(message: Message): Message {
  const old = notes.get(message);
  if (old) {
    return old;
  }
  const late = news(message);
  let res = message;
  if (message.role === 'tool') {
    res = { role: 'tool', content: message.content.map((block) => shorten(block)) };
  } else if (late) {
    const list = late.list.map((part) => ({
      ...part,
      result: (part.failed ? undefined : note(part.call, part.result)) ?? part.result,
    }));
    res = { role: 'user', content: late.head + JSON.stringify(list), from: 'task' };
  }
  notes.set(message, res);
  return res;
}

function hasresult(message: Message): boolean {
  return message.role === 'tool' || (message.role === 'user' && message.from === 'task');
}

/** When to shrink, and what to leave alone. */
export type Room = {
  /** How many tokens the messages may have. */
  readonly limit: number;
  /** How many of the last messages with results stay whole. */
  readonly keep: number;
};

/**
 * Replaces old, long results by short notes once a conversation is too long. It
 * goes through the messages in order, as if each one had just come. So what it
 * does to the first messages never depends on later ones until the next round,
 * and the cache of a provider stays useful between rounds.
 *
 * @param messages - The conversation. It is not changed.
 * @param room - When to shrink.
 * @returns As many messages, some of them shorter.
 */
export function shrink(messages: readonly Message[], room: Room): readonly Message[] {
  const { limit, keep } = room;
  // Most conversations are short, and get back what they gave.
  if (limit === Infinity || total(messages) <= limit) {
    return messages;
  }
  const res = [...messages];
  const spots: number[] = [];
  const now = { size: 0, next: 0 };
  for (const [at, message] of messages.entries()) {
    now.size += weight(message);
    if (hasresult(message)) {
      spots.push(at);
    }
    const end = now.size > limit ? (spots.at(-keep) ?? 0) : 0;
    let { size, next } = now;
    for (; next < end && size > limit * cfg.part.low; next += 1) {
      const old = messages[next];
      size -= old ? weight(old) - weight(small(old)) : 0;
    }
    // A small gain is not worth a request that the provider has not cached.
    if (now.size - size >= limit * cfg.part.gain) {
      const part = messages.slice(now.next, next).map((old) => small(old));
      res.splice(now.next, part.length, ...part);
      Object.assign(now, { size, next });
    }
  }
  return res;
}

/**
 * Finds a result word for word.
 *
 * @param messages - The whole conversation, as it is saved.
 * @param id - The id of the call.
 * @returns The result as text, if there is one.
 */
export function recall(messages: readonly Message[], id: string): string | undefined {
  for (const message of messages.toReversed()) {
    const found = news(message)?.list.find(({ call }) => call === id);
    if (found) {
      return written(found.result);
    }
    const block =
      message.role === 'tool' ? message.content.find((one) => one.id === id) : undefined;
    if (block) {
      return written(block.data);
    }
  }
  return undefined;
}
