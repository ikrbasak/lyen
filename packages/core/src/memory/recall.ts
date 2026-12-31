import type { MemoryOptions } from '#src/memory/create';
import type { Owner } from '#src/memory/memory';
import { talk } from '#src/memory/turns';
import type { Kept } from '#src/memory/turns';

const defaults = { top: 3, score: 0.3, more: 20 } as const;

/** Finds turns by what they mean. Does nothing if a memory has no `recall`. */
export type Recall = {
  /** How many turns the model gets at most. */
  readonly top: number;
  /** The keys of similar turns. More than `top`, because some may be in the conversation already. */
  readonly find: (owner: Owner, text: string, signal: AbortSignal) => Promise<readonly string[]>;
  readonly learn: (owner: Owner, turns: readonly Kept[], signal: AbortSignal) => Promise<void>;
  readonly drop: (thread: string) => Promise<void>;
  readonly check: () => Promise<void>;
};

export function createRecall(opts: MemoryOptions['recall']): Recall {
  const { top = defaults.top, score = defaults.score } = opts ?? {};
  const res: Recall = {
    top,
    find: async ({ user, thread = '' }, text, signal) => {
      if (!opts || text === '') {
        return [];
      }
      const [vector] = await opts.embedder.embed([text], signal);
      const where = user === undefined ? { thread } : { user };
      const query = { where, top: top + defaults.more };
      const found = vector ? await opts.vectors.find({ ...query, vector }) : [];
      return found.filter((item) => item.score >= score).map(({ id }) => id);
    },
    learn: async ({ user, thread = '' }, turns, signal) => {
      if (!opts || turns.length === 0) {
        return;
      }
      const texts = turns.map(({ messages }) => talk(messages));
      const vectors = await opts.embedder.embed(texts, signal);
      const data = { thread, ...(user !== undefined && { user }) };
      const items = turns.flatMap(({ key: id }, at) => {
        const vector = vectors[at];
        return vector ? [{ id, vector, data }] : [];
      });
      await opts.vectors.set(items);
    },
    drop: async (thread) => opts?.vectors.delete({ thread }),
    check: async () => opts?.vectors.check?.(),
  };
  return res;
}
