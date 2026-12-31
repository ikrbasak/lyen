import type { Message } from '#src/agent/message';
import type { Threads } from '#src/memory/threads';
import type { Scope } from '#src/run/scope';
import type { Unit } from '#src/tool/exec';

/** Whose memory a run uses. */
export type Owner = {
  /** The conversation. */
  readonly thread?: string | undefined;
  /** The person, across conversations. */
  readonly user?: string | undefined;
};

/** What an agent gets from its memory before it starts. */
export type Remembered = {
  /** Facts for the model, which come after the instructions. */
  readonly facts: readonly string[];
  /** The conversation so far. */
  readonly messages: readonly Message[];
  /** Tools for the model to change its memory with, by name. */
  readonly tools: Readonly<Record<string, Unit>>;
};

/** What a run added to a conversation. */
export type Turn = {
  /** What was asked and answered. */
  readonly messages: readonly Message[];
  /** When the run began, in milliseconds since 1970. */
  readonly time: number;
};

/**
 * What an agent remembers between runs. {@link createMemory} makes one that
 * works with any store; write your own to keep memory somewhere else.
 *
 * @example
 * ```ts
 * const forgetful: Memory = {
 *   load: async () => ({ facts: ["You have no memory."], messages: [], tools: {} }),
 *   save: async () => {},
 *   read: async () => [],
 *   delete: async () => {},
 * };
 * ```
 */
export type Memory = {
  /** Called before the first step, and again when a run goes on. */
  load(owner: Owner, messages: readonly Message[], scope: Scope): Promise<Remembered>;
  /** Called once a run has its answer. Can be called again for the same run after a crash. */
  save(owner: Owner, turn: Turn, scope: Scope): Promise<void>;
  /** Reads the last messages of a conversation. */
  read(thread: string): Promise<readonly Message[]>;
  /** Forgets a conversation, or everything about a person. */
  delete(owner: Owner): Promise<void>;
  /**
   * Whose conversations these are, and what was said in them. Needed for `app.say` and
   * `app.listen`.
   */
  readonly threads?: Pick<Threads, 'get' | 'turns'>;
  /** Rejects if it cannot be reached. Used by `app.ready` and `app.health`. */
  check?(): Promise<void>;
};
