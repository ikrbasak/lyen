import { newid } from '#src/run/id';
import { textof } from '#src/agent/message';
import type { List } from '#src/memory/list';
import type { Owner, Turn } from '#src/memory/memory';
import type { Notebook } from '#src/memory/notes';
import type { Recall } from '#src/memory/recall';
import type { ThreadInfo, Threads } from '#src/memory/threads';
import type { Talks } from '#src/memory/turns';
import { NotFoundError } from '#src/run/error';

const cfg = { name: 60, page: 50, fallback: 'New conversation' } as const;

/** What a memory does to its list of threads. */
export type Directory = {
  readonly threads: Threads;
  /** Rejects if a thread belongs to someone else. */
  readonly guard: (owner: Owner) => Promise<void>;
  /** Notes that a thread was used. Returns it if it is new. */
  readonly touch: (owner: Owner, turn: Turn) => Promise<ThreadInfo | undefined>;
  /** Replaces the first name of a thread, unless someone has changed it. */
  readonly name: (old: ThreadInfo, name: string) => Promise<void>;
};

function short(text: string): string {
  const line = text.replaceAll(/\s+/gu, ' ').replaceAll(/^[ "'“”]+|[ "'“”]+$/gu, '');
  return line.length > cfg.name ? `${line.slice(0, cfg.name - 1).trimEnd()}…` : line;
}

function firstname({ messages }: Turn): string {
  const message = messages.find(({ role }) => role === 'user');
  const name = message ? short(textof(message)) : '';
  return name === '' ? cfg.fallback : name;
}

type Parts = {
  readonly list: List;
  readonly kept: Talks;
  readonly notes: Notebook;
  readonly recall: Recall;
};

function manage({ list, kept, notes, recall }: Parts): Threads {
  async function need(id: string): Promise<ThreadInfo> {
    const info = await list.get(id);
    if (!info) {
      throw new NotFoundError('thread', id);
    }
    return info;
  }

  const threads: Threads = {
    get: list.get,
    list: async ({ user, first = cfg.page, after } = {}) => list.page(user, { first, after }),
    all: async ({ first = cfg.page, after } = {}) => list.any(first, after),
    set: async (id, change) => {
      const old = await need(id);
      await list.put({ ...old, ...change }, old);
    },
    turns: async (id, { last } = {}) => kept.turns(id, last),
    copy: async (from, { id = newid(), until, name } = {}) => {
      const old = await need(from);
      if (await list.get(id)) {
        throw new Error(`There is already a thread "${id}"`);
      }
      const turns = await kept.copy(from, id, until);
      if (until !== undefined && turns.length === 0) {
        throw new NotFoundError('run', until);
      }
      await notes.copy(from, id);
      const { user, data } = old;
      if (user === undefined) {
        // Recall looks at one thread only, so it needs the turns under the new one.
        await recall.learn({ thread: id }, turns, new AbortController().signal);
      }
      const time = Date.now();
      const info = { id, name: name ?? old.name, user, time, begun: time, from, data };
      // Last, so that nobody sees a thread that is only half there.
      await list.put(info);
      return info;
    },
    cut: async (id, { run, text }) => {
      const { user } = await need(id);
      const turn = await kept.cut(id, run, text);
      if (!turn) {
        throw new NotFoundError('run', run);
      }
      await recall.learn({ thread: id, user }, [turn], new AbortController().signal);
    },
  };
  return threads;
}

export function directory(parts: Parts): Directory {
  const { list } = parts;
  const res: Directory = {
    threads: manage(parts),
    guard: async ({ thread, user }) => {
      const info = thread === undefined || user === undefined ? undefined : await list.get(thread);
      if (info?.user !== undefined && info.user !== user) {
        throw new NotFoundError('thread', info.id);
      }
    },
    touch: async ({ thread: id = '', user }, turn) => {
      const old = await list.get(id);
      const time = Math.max(turn.time, old?.time ?? 0);
      const info = { ...(old ?? { id, name: firstname(turn), user, begun: time }), time };
      await list.put(info, old);
      return old ? undefined : info;
    },
    name: async (old, text) => {
      const name = short(text);
      const now = await list.get(old.id);
      if (name !== '' && now?.name === old.name) {
        await list.put({ ...now, name }, now);
      }
    },
  };
  return res;
}
