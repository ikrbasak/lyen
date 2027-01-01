import type { Sip } from '#src/call/take';
import type { CallPart } from '#src/call/types';
import { queue } from '#src/queue';

type Item = { readonly part: CallPart; readonly sip?: Sip };

/** What goes out to the person, and how far their player is. */
export type Stage = {
  readonly tell: (part: CallPart) => void;
  readonly give: (sip: Sip) => void;
  /** Whether there is sound that they have not heard yet. */
  readonly loud: () => boolean;
  /** Takes back what they have not heard. */
  readonly hush: () => void;
  readonly end: (...error: readonly [error?: unknown]) => void;
  readonly read: () => AsyncGenerator<CallPart>;
};

/**
 * Makes the way out. The player is taken to play one piece after the other, without a stop.
 *
 * @returns The stage.
 */
export function createStage(): Stage {
  const items = queue<Item>();
  const now = { end: 0 };

  async function* read(): AsyncGenerator<CallPart> {
    for await (const { part, sip } of items.items) {
      if (sip) {
        sip.from = Math.max(now.end, performance.now());
        now.end = sip.from + sip.ms;
      }
      yield part;
    }
  }
  const stage: Stage = {
    tell: (part) => {
      items.push({ part });
    },
    give: (sip) => {
      items.push({ part: { type: 'sound', ...sip.piece }, sip });
    },
    loud: () => now.end > performance.now() || items.has(({ sip }) => sip !== undefined),
    hush: () => {
      items.drop(({ sip }) => sip !== undefined);
      now.end = 0;
      items.push({ part: { type: 'interrupted' } });
    },
    end: items.end,
    read,
  };
  return stage;
}
