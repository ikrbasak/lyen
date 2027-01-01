import { pages } from '#src/service/pages';
import type { Aged } from '#src/service/pages';
import type { Message } from '#src/agent/message';
import { plain, textof } from '#src/agent/message';
import { total } from '#src/agent/weight';
import type { MemoryOptions } from '#src/memory/create';
import { enc, iskept, markof, prefixof, runof, turns } from '#src/memory/keys';
import type { Kept } from '#src/memory/keys';
import { expose, resolve, timeof } from '#src/memory/late';
import type { Turn } from '#src/memory/memory';
import { writer } from '#src/memory/summary';
import type { Summary, Writer } from '#src/memory/summary';
import type { ThreadTurn } from '#src/memory/threads';
import { trim } from '#src/memory/trim';
import type { Scope } from '#src/run/scope';
import type { Entry, Store } from '#src/service/store';

const defaults = { last: 20, keep: 4 } as const;
// The part of the limit at which a summary begins, so that it is done before it is needed.
// `near` is where a turn is looked for first: it is usually one of the last.
const cfg = { begin: 0.6, near: 5 } as const;

function issummary(value: unknown): value is Summary {
  return typeof value === 'object' && value !== null && 'text' in value && 'until' in value;
}

export function messagesof(list: readonly Kept[]): readonly Message[] {
  return list.flatMap(({ messages }) => messages);
}

// What people and the model said, without tool calls.
export function talk(messages: readonly Message[]): string {
  return messages
    .filter(
      (message) =>
        message.role === 'assistant' || (message.role === 'user' && message.from === undefined),
    )
    .map((message) => ({ role: message.role, text: textof(plain(message)) }))
    .filter(({ text }) => text !== '')
    .map(({ role, text }) => `${role}: ${text}`)
    .join('\n');
}

function latest(entries: readonly Entry[], run: string): Kept | undefined {
  return turns(entries).findLast(({ key }) => runof(key) === run);
}

// Leaves of what the agent said in a turn only the text that the person got.
async function shorten(
  store: Store,
  thread: string,
  { run, text }: { readonly run: string; readonly text: string },
): Promise<Kept | undefined> {
  const prefix = prefixof(thread);
  const near = latest(await store.list(prefix, { last: cfg.near }), run);
  const old = near ?? latest(await store.list(prefix), run);
  if (!old) {
    return undefined;
  }
  const { messages } = trim(old.messages, text);
  await store.set(old.key, { messages });
  return { key: old.key, messages };
}

export type Recent = {
  readonly summary?: Summary;
  readonly list: readonly Kept[];
};

// The conversations of one store.
export type Talks = {
  /** The turns after the summary, or the last ones. */
  readonly recent: (thread: string) => Promise<Recent>;
  readonly add: (thread: string, turn: Turn, scope: Scope) => Promise<string>;
  /** Sums up older turns. Waits for that only if the conversation is already too long. */
  readonly shorten: (thread: string, scope: Scope) => Promise<void>;
  /** Reads turns word for word, whatever was summed up. */
  readonly turns: (thread: string, last?: number) => Promise<readonly ThreadTurn[]>;
  /** Copies the turns up to one run, or all. Returns the copies, none if there is no such run. */
  readonly copy: (from: string, to: string, until: string | undefined) => Promise<readonly Kept[]>;
  /** Shortens what the agent said in one turn. Returns the turn, if there is one. */
  readonly cut: (thread: string, run: string, text: string) => Promise<Kept | undefined>;
  readonly drop: (thread: string) => Promise<void>;
  /** Removes the turns that began until a time. A run that ends meanwhile keeps its own. */
  readonly fade: (thread: string, until: number, opts: Omit<Aged, 'age'>) => Promise<void>;
};

type Read = (thread: string) => Promise<Recent>;

function reader({ store, last = defaults.last, compact }: MemoryOptions): Read {
  return async (thread) => {
    const prefix = prefixof(thread);
    const summary = compact && (await store.get(`summary/${enc(thread)}`));
    if (!compact) {
      return { list: turns(await store.list(prefix, { last })) };
    }
    if (!issummary(summary)) {
      return { list: turns(await store.list(prefix)) };
    }
    const rest = await store.list(prefix, { after: summary.until });
    return { summary, list: await resolve(store, thread, rest) };
  };
}

// Writes the summaries, if the memory has any.
function summing({ store, compact }: MemoryOptions, recent: Read): Writer | undefined {
  if (!compact) {
    return undefined;
  }
  return writer({
    model: compact.model,
    read: async (thread) => {
      const { summary, list } = await recent(thread);
      const old = list.slice(0, -(compact.keep ?? defaults.keep));
      const covers = old.map(({ key, place = key }) => place);
      const until = covers.at(-1);
      const before = summary ? `Summary so far:\n${summary.text}\n\n` : '';
      const text = before + talk(messagesof(old));
      return until === undefined ? undefined : { text, until, covers, after: summary?.until };
    },
    write: async (thread, { text, until, covers, after = '' }) => {
      // Another process may have deleted the conversation meanwhile.
      if ((await store.get(until)) === undefined) {
        return;
      }
      await store.set(`summary/${enc(thread)}`, { text, until } satisfies Summary);
      // A run that ended meanwhile looks for the summary after it has saved its turn. This
      // looks for the turn after it has saved the summary, so one of the two finds the other.
      const known = new Set(covers);
      const all = turns(await store.list(prefixof(thread), { after }));
      for (const { key } of all.filter((turn) => turn.key <= until && !known.has(turn.key))) {
        await expose(store, thread, key, until);
      }
    },
  });
}

export function talks(opts: MemoryOptions): Talks {
  const { store, compact } = opts;
  const recent = reader(opts);
  const sums = summing(opts, recent);

  const res: Talks = {
    recent,
    add: async (thread, { messages, time }, { id, path }) => {
      // The same run always writes the same key, so saving twice changes nothing.
      const key = `${prefixof(thread)}${timeof(time)}/${enc(id)}/${enc(path.join('.'))}`;
      await store.set(key, { messages });
      const summary = compact && (await store.get(`summary/${enc(thread)}`));
      if (issummary(summary) && key <= summary.until) {
        await expose(store, thread, key, summary.until);
      }
      return key;
    },
    shorten: async (thread, scope) => {
      if (!compact || !sums) {
        return;
      }
      const { list } = await recent(thread);
      const size = total(messagesof(list));
      if (size > compact.tokens * cfg.begin) {
        const done = sums.start(thread, scope);
        await (size > compact.tokens ? done : undefined);
      }
    },
    turns: async (thread, count) => {
      const last = await store.list(prefixof(thread), count === undefined ? {} : { last: count });
      const part = turns(last);
      // Some entries only point to a turn that was late.
      const whole = part.length === last.length || count === undefined;
      const list = whole ? part : turns(await store.list(prefixof(thread))).slice(-count);
      return list.map(({ key, messages }) => {
        const [time = '', run = ''] = markof(key).split('/');
        return { run: decodeURIComponent(run), time: Number(time), messages };
      });
    },
    copy: async (from, to, until) => {
      const all = await store.list(prefixof(from));
      const end = all.findLastIndex(({ key, value }) => iskept(value) && runof(key) === until) + 1;
      const list = until === undefined ? all : all.slice(0, end);
      const copies = list.map(({ key, value }) => ({ key: prefixof(to) + markof(key), value }));
      await Promise.all(copies.map(async ({ key, value }) => store.set(key, value)));
      const summary = await store.get(`summary/${enc(from)}`);
      // One that covers more than was copied would tell what comes later.
      if (issummary(summary) && list.some(({ key }) => key === summary.until)) {
        const moved: Summary = { ...summary, until: prefixof(to) + markof(summary.until) };
        await store.set(`summary/${enc(to)}`, moved);
      }
      return turns(copies);
    },
    cut: async (thread, run, text) => shorten(store, thread, { run, text }),
    fade: async (thread, until, more) => {
      for await (const { key } of pages(store, prefixof(thread), more)) {
        if (Number(markof(key).split('/')[0]) <= until) {
          await store.delete(key);
        }
      }
    },
    drop: async (thread) => {
      await sums?.stop(thread);
      await store.clear(prefixof(thread));
      await store.delete(`summary/${enc(thread)}`);
    },
  };
  return res;
}
