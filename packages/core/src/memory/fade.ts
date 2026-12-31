import type { List } from '#src/memory/list';
import type { Talks } from '#src/memory/turns';
import { before } from '#src/service/pages';
import type { Aged } from '#src/service/pages';

type Parts = {
  readonly list: List;
  readonly kept: Talks;
  /** Forgets one conversation. */
  readonly drop: (id: string) => Promise<void>;
};

// Forgets the conversations that nobody has used for a while. Returns how many.
export async function fade({ list, kept, drop }: Parts, opts: Aged): Promise<number> {
  const time = before(opts.age);
  let count = 0;
  for await (const { id } of list.all(opts)) {
    const old = await list.get(id);
    if (old && old.time <= time) {
      // Old turns first and one by one, so that a run that ends now does not lose its own.
      await kept.fade(id, time, opts);
      const now = await list.get(id);
      if (now?.time === old.time) {
        await drop(id);
        count += 1;
      }
    }
  }
  return count;
}
