import type { Owner, Remembered } from '#src/memory/memory';
import type { Store } from '#src/service/store';
import { parse } from '#src/tool/schema';
import type { Schema } from '#src/tool/schema';

/** A person, or a conversation that names none. */
export type NotesOwner = { readonly user: string } | { readonly thread: string };

/**
 * What agents have noted about people, for a page where they see and correct it. It does not know
 * who asks, so take the `user` from your own session.
 *
 * @example
 * ```ts
 * const known = await memory.notes.get({ user: "ada" });
 * ```
 */
export type Notes = {
  /** Reads the notes, in the shape of the `notes` of the memory, or `{ notes: string }`. */
  readonly get: (owner: NotesOwner) => Promise<unknown>;
  /**
   * Replaces the notes. Rejects with a {@link ValidationError} if they have another shape, and if
   * the memory has no `notes`.
   */
  readonly set: (owner: NotesOwner, notes: unknown) => Promise<void>;
  /** Removes only the notes, and no conversation. */
  readonly delete: (owner: NotesOwner) => Promise<void>;
};

/** Facts that an agent keeps by itself. */
export type Notebook = {
  readonly read: (owner: Owner) => Promise<Pick<Remembered, 'facts' | 'tools'>>;
  /** Copies the notes of one conversation to another. */
  readonly copy: (from: string, to: string) => Promise<void>;
  readonly drop: (owner: Owner) => Promise<void>;
  readonly notes: Notes;
};

// Written by hand, because core does not depend on a validator.
function schema(): Record<string, unknown> {
  return {
    type: 'object',
    properties: { notes: { type: 'string', description: 'Everything worth remembering' } },
    required: ['notes'],
    additionalProperties: false,
  };
}

const plain: Schema<{ notes: string }> = {
  '~standard': {
    version: 1,
    vendor: 'lyen',
    validate: (value) =>
      typeof value === 'object' &&
      value !== null &&
      'notes' in value &&
      typeof value.notes === 'string'
        ? { value: { notes: value.notes } }
        : { issues: [{ message: 'Expected `notes` as a text' }] },
    jsonSchema: { input: schema, output: schema },
  },
};

function threadkey(thread: string): string {
  return `notes/thread/${encodeURIComponent(thread)}`;
}

function userkey(user: string): string {
  return `notes/user/${encodeURIComponent(user)}`;
}

function keyof({ user, thread }: Owner): string | undefined {
  if (user !== undefined) {
    return userkey(user);
  }
  return thread === undefined ? undefined : threadkey(thread);
}

function place(owner: NotesOwner): string {
  return 'user' in owner ? userkey(owner.user) : threadkey(owner.thread);
}

/**
 * Lets an agent keep notes in a store, with a tool that replaces them.
 *
 * @param store - Where the notes are kept.
 * @param shape - The shape of the notes, `true` for text, or nothing for no notes.
 * @returns The notes of every person and conversation.
 */
export function notebook(store: Store, shape: true | Schema | undefined): Notebook {
  const input = shape === true ? plain : shape;
  const notes: Notebook = {
    notes: {
      get: async (owner) => store.get(place(owner)),
      set: async (owner, value) => {
        if (!input) {
          throw new Error('This memory keeps no notes');
        }
        await store.set(place(owner), await parse(input, value, 'notes'));
      },
      delete: async (owner) => store.delete(place(owner)),
    },
    read: async (owner) => {
      const key = keyof(owner);
      if (!input || key === undefined) {
        return { facts: [], tools: {} };
      }
      const old = await store.get(key);
      return {
        facts: old === undefined ? [] : [`Your notes:\n${JSON.stringify(old)}`],
        tools: {
          remember: {
            id: 'remember',
            name: 'Remember',
            description:
              'Replaces your notes about the user. Call it when you learn something that will matter later. Repeat what is still true.',
            input,
            needs: [],
            approve: () => false,
            run: async (ctx): Promise<unknown> => {
              await store.set(key, ctx.input);
              return 'Remembered';
            },
          },
        },
      };
    },
    copy: async (from, to) => {
      const old = await store.get(threadkey(from));
      if (old !== undefined) {
        await store.set(threadkey(to), old);
      }
    },
    drop: async ({ user, thread }) => {
      const keys = [keyof({ user }), keyof({ thread })];
      await Promise.all(keys.map(async (key) => key !== undefined && store.delete(key)));
    },
  };
  return notes;
}
