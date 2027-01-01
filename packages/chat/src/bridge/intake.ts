import { NotFoundError, ValidationError } from '@lyen/core';
import type { Box, Item } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import { hopeless } from '#src/bridge/hand';
import { createPen } from '#src/bridge/pen';
import { pressed } from '#src/bridge/question';
import type { Questions } from '#src/bridge/question';
import { userof } from '#src/bridge/route';
import { words } from '#src/bridge/words';
import type { Click, Incoming } from '#src/platform';

const cfg = { tries: 5, lost: 15_000 } as const;

/** A message that the agent has to answer. */
export type Message = Item<Incoming>;

/** What the parts that look after one conversation share. */
export type Room = {
  readonly desk: Desk;
  readonly box: Box;
  readonly questions: Questions;
  readonly thread: string;
  readonly signal: AbortSignal;
  /** The messages that wait for an answer, by the id of the platform. */
  readonly open: Map<string, Message>;
  /** Messages that were said before, and until when to look for the run that read them. */
  readonly lost: Map<string, number>;
  /** The times of the pauses that have an answer. */
  readonly answered: Set<number>;
  /** The keys of what was taken. */
  readonly known: Set<string>;
  /** How often looking after this conversation failed before. */
  readonly tries: number;
};

/**
 * Does something in a chat, and goes on if it can never work, for example in a deleted channel.
 *
 * @param room - The conversation.
 * @param work - What to do.
 */
export async function tolerate(room: Room, work: () => Promise<unknown>): Promise<void> {
  try {
    await work();
  } catch (error) {
    if (!hopeless(error)) {
      throw error;
    }
    room.desk.log.warn({ err: error, thread: room.thread }, 'The chat does not take a message');
  }
}

/**
 * Tells a person that there will be no answer, and forgets the message.
 *
 * @param room - The conversation.
 * @param item - The message.
 */
export async function apologize(room: Room, item: Message): Promise<void> {
  const { desk, box, thread, signal, open } = room;
  const pen = createPen(desk, {
    id: `${thread}/${item.arrival.id}`,
    thread,
    place: item.place,
    signal,
  });
  await tolerate(room, async () => pen.show(() => [desk.words.failed], { whole: true }));
  await box.finish(item);
  open.delete(item.arrival.id);
  await pen.drop();
}

async function click(room: Room, item: Item, arrival: Click): Promise<void> {
  const { desk, box, questions, answered } = room;
  const found = await pressed(desk, arrival);
  const now = await questions.open();
  const { author } = arrival;
  if (found && now?.id === found.ticket.id && (await questions.allowed(now, author))) {
    await tolerate(room, async () => questions.answer(now, found.choice, author));
    answered.add(now.pause);
  }
  await box.finish(item);
}

// Takes a message as the answer to a question without buttons. Returns whether it was one.
async function reply(room: Room, item: Item, { text, author }: Incoming): Promise<boolean> {
  const { box, questions, answered } = room;
  const ticket = await questions.open();
  const fits = ticket?.choices.length === 0 && item.time > ticket.time && text.trim() !== '';
  if (!ticket || !fits || !(await questions.allowed(ticket, author))) {
    return false;
  }
  // First, so that after a crash it is not taken for something new.
  await box.finish(item);
  await tolerate(room, async () => questions.answer(ticket, { label: '', value: text }, author));
  answered.add(ticket.pause);
  return true;
}

// Only a sign for people, so nothing waits for it. While a question is open, a person is asked and
// the agent does nothing.
async function sign(room: Room, { place, arrival }: Message): Promise<void> {
  const { desk, signal, questions } = room;
  try {
    if (desk.platform.typing && (await questions.open()) === undefined) {
      await desk.platform.typing(place, arrival.id, { signal });
    }
  } catch (error) {
    desk.log.debug({ err: error }, 'Nobody sees that the agent works');
  }
}

async function say(room: Room, item: Message): Promise<void> {
  const { desk, thread, signal, open, lost, tries } = room;
  const { arrival } = item;
  open.set(arrival.id, item);
  void sign(room, item);
  const said = await words(desk, arrival, signal);
  signal.throwIfAborted();
  try {
    const context = desk.context?.(arrival);
    const line = { ...said, thread, user: userof(desk, arrival) };
    const { run } = await desk.app.say(desk.agent, line, {
      id: arrival.id,
      ...(desk.busy && { busy: desk.busy }),
      ...(context && { context }),
    });
    if (run === undefined) {
      lost.set(arrival.id, Date.now() + cfg.lost);
    }
  } catch (error) {
    const final = error instanceof ValidationError || error instanceof NotFoundError;
    if (!final && tries < cfg.tries) {
      throw error;
    }
    desk.log.error({ err: error, thread }, 'A message could not be given to the agent');
    await apologize(room, item);
  }
}

async function take(room: Room, item: Item): Promise<void> {
  const { arrival } = item;
  if (await room.box.done(item)) {
    await room.box.finish(item);
  } else if (arrival.type === 'click') {
    await click(room, item, arrival);
  } else if (!(await reply(room, item, arrival))) {
    const empty = arrival.text.trim() === '' && arrival.files.length === 0;
    await (item.only === true || empty ? room.box.finish(item) : say(room, { ...item, arrival }));
  }
}

/**
 * Takes all that has arrived in a conversation since the last time.
 *
 * @param room - The conversation.
 */
export async function intake(room: Room): Promise<void> {
  const { box, thread, known, signal } = room;
  const all = await box.list(thread);
  // Clicks first, because a run that goes on can read the messages.
  for (const item of all.toSorted(
    (one, two) => Number(two.arrival.type === 'click') - Number(one.arrival.type === 'click'),
  )) {
    signal.throwIfAborted();
    if (!known.has(item.key)) {
      await take(room, item);
      known.add(item.key);
    }
  }
}
