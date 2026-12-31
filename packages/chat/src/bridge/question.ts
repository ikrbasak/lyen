import { randomUUIDv7 } from 'node:crypto';
import { NotFoundError } from '@lyen/core';
import { rootof } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import type { Choice } from '#src/bridge/options';
import { createPen } from '#src/bridge/pen';
import type { Pen } from '#src/bridge/pen';
import { sight } from '#src/bridge/view';
import { isdata } from '#src/data';
import type { Click, Person, Place } from '#src/platform';

const cfg = { label: 60 } as const;

/** A question that people see. */
export type Ticket = {
  readonly id: string;
  readonly thread: string;
  readonly place: Place;
  readonly run: string;
  /** When the run paused, which tells apart two questions that look the same. */
  readonly pause: number;
  /** When it was shown. */
  readonly time: number;
  readonly question: unknown;
  readonly text: string;
  readonly choices: readonly Choice[];
  /** Who wrote the messages that the run works on. */
  readonly own: readonly string[];
  /** Whether an answer was being given. After a crash nobody knows, so it is asked again. */
  readonly taken?: boolean;
};

export type Paused = Pick<Ticket, 'run' | 'pause' | 'question' | 'own' | 'place'>;

/** The question of one conversation. There is never more than one. */
export type Questions = {
  /** The question that is open, if there is one. */
  readonly open: () => Promise<Ticket | undefined>;
  /** Shows a question, unless it is there. */
  readonly show: (paused: Paused) => Promise<Ticket>;
  /** Whether a person may answer it. */
  readonly allowed: (ticket: Ticket, author: Person) => Promise<boolean>;
  /** Gives an answer, without a label if a person wrote it. Returns false if the question was not open any more. */
  readonly answer: (ticket: Ticket, choice: Choice, author: Person) => Promise<boolean>;
  /** Takes the buttons away, if the question is one of this run. */
  readonly close: (run: string) => Promise<void>;
};

function isticket(value: unknown): value is Ticket {
  return isdata(value) && 'pause' in value && 'choices' in value;
}

function ticketkey(chat: string, id: string): string {
  return `${rootof(chat)}ask/${id}`;
}

// Finds the question and the answer that a click is for. An old one finds nothing.
export async function pressed(
  { store, id }: Pick<Desk, 'store' | 'id'>,
  { value }: Pick<Click, 'value'>,
): Promise<{ readonly ticket: Ticket; readonly choice: Choice } | undefined> {
  const [, name = '', at = ''] = /^(?<name>[\w-]{36}):(?<at>\d{1,3})$/u.exec(value) ?? [];
  const ticket = name === '' ? undefined : await store.get(ticketkey(id, name));
  const choice = isticket(ticket) ? ticket.choices[Number(at)] : undefined;
  return isticket(ticket) && choice ? { ticket, choice } : undefined;
}

// A name as plain text, because anyone can choose any.
export function named({ id, name = '' }: Person): string {
  const plain = name.replaceAll(/[^\p{L}\p{M}\p{N} .'-]/gu, '').trim();
  return plain === '' ? id : `${plain.slice(0, cfg.label)} (${id})`;
}

export function questions(desk: Desk, thread: string, signal: AbortSignal): Questions {
  const { store, words, app, allow } = desk;
  const pointer = `${rootof(desk.id)}asked/${encodeURIComponent(thread)}`;

  function penof({ id, place }: Ticket): Pen {
    return createPen(desk, { id, thread, place, signal });
  }
  async function current(): Promise<Ticket | undefined> {
    const id = await store.get(pointer);
    const ticket = typeof id === 'string' ? await store.get(ticketkey(desk.id, id)) : undefined;
    return isticket(ticket) ? ticket : undefined;
  }
  async function retire(ticket: Ticket, note: string): Promise<void> {
    const pen = penof(ticket);
    await pen.show(() => [`${ticket.text}\n\n_${note}_`], { whole: true });
    await store.delete(pointer);
    await store.delete(ticketkey(desk.id, ticket.id));
    await pen.drop();
  }
  async function draw(ticket: Ticket): Promise<void> {
    const buttons = ticket.choices.map(({ label, style }, at) => ({
      label: label.slice(0, cfg.label),
      value: `${ticket.id}:${at}`,
      ...(style && { style }),
    }));
    await penof(ticket).show(
      () => [ticket.choices.length === 0 ? `${ticket.text}\n\n_${words.reply}_` : ticket.text],
      { whole: true, buttons },
    );
  }
  const res: Questions = {
    open: async () => {
      const ticket = await current();
      return ticket?.taken === true ? undefined : ticket;
    },
    show: async (paused) => {
      const old = await current();
      if (old && old.run === paused.run && old.pause === paused.pause && old.taken !== true) {
        await draw(old);
        return old;
      }
      await (old && retire(old, words.closed));
      const ticket: Ticket = {
        ...paused,
        ...sight(desk, paused.question),
        id: randomUUIDv7(),
        thread,
        time: Date.now(),
      };
      await store.set(ticketkey(desk.id, ticket.id), ticket);
      await store.set(pointer, ticket.id);
      await draw(ticket);
      return ticket;
    },
    allowed: async ({ question, run, own }, author) =>
      allow({ author, question, run, own: own.includes(author.id) }),
    answer: async (ticket, { label, value }, author) => {
      // First, so that a crash cannot give the answer to a question that comes later.
      await store.set(ticketkey(desk.id, ticket.id), { ...ticket, taken: true });
      try {
        await app.answer(ticket.run, value, { time: ticket.pause });
      } catch (error) {
        if (!(error instanceof NotFoundError)) {
          throw error;
        }
        await retire(ticket, words.closed);
        return false;
      }
      await retire(ticket, [label, named(author)].filter((word) => word !== '').join(' · '));
      return true;
    },
    close: async (run) => {
      const ticket = await current();
      await (ticket?.run === run && retire(ticket, words.closed));
    },
  };
  return res;
}
