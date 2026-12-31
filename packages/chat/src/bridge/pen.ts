import { createHash } from 'node:crypto';
import type { Desk } from '#src/bridge/desk';
import { createHand } from '#src/bridge/hand';
import { createPaper } from '#src/bridge/sheet';
import type { Button, Place, Post } from '#src/platform';
import { split } from '#src/split';

const cfg = { key: 22 } as const;

type How = {
  /** Whether nothing follows, so that what is too much goes. */
  readonly whole: boolean;
  /** Under the last message. */
  readonly buttons?: readonly Button[];
};

/** Writes the texts of one run or question, and keeps what is there in step with them. */
export type Pen = {
  /** `texts` is read again before each message, because it can grow while the platform is slow. */
  readonly show: (texts: () => readonly string[], how: How) => Promise<void>;
  /** Forgets what was written. It stays in the chat. */
  readonly drop: () => Promise<void>;
};

type Job = {
  readonly id: string;
  readonly thread: string;
  readonly place: Place;
  readonly signal: AbortSignal;
};

// The same for the same message in every process.
function keyof(id: string, at: number, part: number): string {
  const hash = createHash('sha256').update(`${id}/${at}/${part}`).digest('base64url');
  return hash.slice(0, cfg.key);
}

export function createPen(desk: Desk, { id, thread, place, signal }: Job): Pen {
  const { platform } = desk;
  const hand = createHand(desk, { place, signal });
  const { load, save, drop } = createPaper(desk, { id, thread });

  async function write(at: number, part: number, make: () => Post): Promise<void> {
    const sheet = await load();
    const key = keyof(id, at, part);
    const { open } = sheet;
    // Then another process was writing it when it stopped.
    const again = open?.key === key;
    const old = again ? await hand.seek(open) : undefined;
    if (!again) {
      await save({ ...sheet, open: { key, since: Date.now() } });
    }
    const post = old ?? (await hand.send(key, make, again));
    const posts = [...sheet.posts];
    posts[at] = [...(posts[at] ?? []), post];
    await save({ thread, posts });
    if (again) {
      // The platform may have kept an earlier text.
      await hand.change(post, make);
    }
  }
  // Removes messages that belong to an answer that was given up, for example after a crash.
  async function trim(at: number, count: number): Promise<void> {
    const sheet = await load();
    const all = sheet.posts[at] ?? [];
    for (const post of all.slice(count)) {
      await hand.remove(post);
    }
    if (all.length > count) {
      await save({ ...sheet, posts: sheet.posts.with(at, all.slice(0, count)) });
    }
  }
  const res: Pen = {
    drop,
    show: async (texts, { whole, buttons }) => {
      if (!whole && !platform.edit) {
        return;
      }
      const parts = (at: number): readonly string[] => split(texts()[at] ?? '', platform.limit);
      function post(at: number, part: number): Post {
        const all = parts(at);
        const last = at === texts().length - 1 && part === all.length - 1;
        return { text: all[part] ?? '', ...(last && buttons && { buttons }) };
      }
      for (let at = 0; at < texts().length; at += 1) {
        for (let part = 0; part < parts(at).length; part += 1) {
          const { posts } = await load();
          const old = posts[at]?.[part];
          const make = (): Post => post(at, part);
          await (old === undefined ? write(at, part, make) : hand.change(old, make));
        }
        await (whole && trim(at, parts(at).length));
      }
      const { posts } = await load();
      const rest = whole ? [...posts.keys()].slice(texts().length) : [];
      for (const at of rest) {
        await trim(at, 0);
      }
    },
  };
  return res;
}
