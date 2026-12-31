import type { Logger, Store } from '@lyen/core';
import type { FileLimits, Settings, Speaker, Words } from '#src/bridge/options';
import type { Incoming, Platform } from '#src/platform';

const files = {
  max: 5_000_000,
  count: 5,
  types: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'],
} as const;

const words: Words = {
  yes: 'Approve',
  no: 'Decline',
  approve: 'needs your approval',
  reply: 'Reply to answer.',
  closed: 'No longer open.',
  failed: 'Something went wrong. Please try again.',
};

/** All that the parts of one chat share. */
export type Desk = {
  readonly id: string;
  readonly app: Speaker;
  /** The key of the agent. */
  readonly agent: string;
  readonly platform: Platform;
  readonly store: Store;
  readonly log: Logger;
  readonly files: Required<FileLimits>;
  readonly words: Words;
  readonly context: ((message: Incoming) => Readonly<Record<string, unknown>>) | undefined;
  readonly allow: Settings['allow'];
  readonly ask: Settings['ask'] | undefined;
  readonly busy: Settings['busy'] | undefined;
  readonly user: Settings['user'] | undefined;
};

/** The options of `createChat`, once their types no longer matter. */
export type LooseChat = Settings & {
  readonly context?: (message: Incoming) => Readonly<Record<string, unknown>>;
};

export function deskof(app: Speaker, agent: string, opts: LooseChat): Desk {
  const { id, platform, store, log, allow, ask, busy, user, context } = opts;
  return {
    id,
    app,
    agent,
    platform,
    store,
    log: log.child({ chat: id }),
    files: { ...files, ...opts.files },
    words: { ...words, ...opts.words },
    context,
    allow,
    ask,
    busy,
    user,
  };
}
