import type { BrowserContext, Page } from 'playwright-core';
import type { Gate } from '#src/gate';
import type { Hosts } from '#src/hosts';
import type { Mask } from '#src/mask';
import type { BrowserOptions, Limits } from '#src/options';

const cfg = { notes: 20, note: 300 } as const;

/** One tab. */
export type Tab = {
  readonly page: Page;
  /** The name of what it shows now. */
  id: string;
  /** The names of what it showed before. */
  readonly past: Set<string>;
  /** Whether it is about to show something else. */
  moving: boolean;
};

/** The open pages of one session. */
export type Live = {
  readonly desk: Desk;
  readonly context: BrowserContext;
  readonly tabs: Map<Page, Tab>;
  readonly mask: Mask;
  /** Tells the model something with the next result. */
  readonly note: (text: string) => void;
  /** Returns what there is to tell, once. */
  readonly news: () => readonly string[];
  /** The hosts that the gate has refused since the last address was opened. */
  readonly refused: Set<string>;
  /** Files that are being handed over. */
  readonly files: Set<Promise<void>>;
  readonly close: () => Promise<void>;
};

/** What all sessions of a browser share. */
export type Desk = {
  readonly opts: BrowserOptions;
  readonly hosts: Hosts;
  readonly limit: Required<Limits>;
  readonly gate: Gate | undefined;
};

/** A session and its key. */
export type Room = { readonly key: string; readonly live: Live };

/**
 * Collects what to tell a model with the next result.
 *
 * @param mask - Hides secrets in it.
 * @returns How to add a note, and how to take all.
 */
export function notebook(mask: Mask): Pick<Live, 'note' | 'news'> {
  const notes = new Set<string>();
  return {
    note: (text): void => {
      if (notes.size < cfg.notes) {
        notes.add(mask.hide(text).slice(0, cfg.note).toWellFormed());
      }
    },
    news: (): readonly string[] => {
      const list = [...notes];
      notes.clear();
      return list;
    },
  };
}

/**
 * Does work that a page causes and nobody waits for. It must not end the program.
 *
 * @param room - The session.
 * @param work - The work.
 * @param what - Said in the log if it fails.
 */
export async function calm(room: Room, work: Promise<void>, what: string): Promise<void> {
  const { live } = room;
  try {
    await work;
  } catch (error) {
    // The message of the browser can hold what was typed.
    const text = live.mask.hide(error instanceof Error ? error.message : String(error));
    const { log, id } = live.desk.opts;
    log.debug({ browser: id, error: text }, what);
  }
}
