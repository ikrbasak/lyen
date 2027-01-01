import type { Item } from '#src/bridge/box';
import type { Desk } from '#src/bridge/desk';
import { pressed, questions } from '#src/bridge/question';
import type { Settings } from '#src/bridge/options';
import type { Click, Incoming, Place } from '#src/platform';

/** Where a message belongs. */
type Rules = Pick<Settings, 'when' | 'per'>;

function meant({ author, direct, mentioned }: Incoming): boolean {
  return author.bot !== true && (direct || mentioned);
}

function placeof({ place, direct, root }: Incoming, per: Settings['per']): Place {
  const thread = place.thread ?? (direct || per === 'channel' ? undefined : root);
  const { channel, url } = place;
  return { channel, ...(thread !== undefined && { thread }), ...(url !== undefined && { url }) };
}

// Ids can hold any sign, so that two places never have the same name.
function nameof(chat: string, { channel, thread }: Place): string {
  const parts = thread === undefined ? [chat, channel] : [chat, channel, thread];
  return parts.map((part) => encodeURIComponent(part)).join('/');
}

// Whose memory a message goes to.
export function userof({ id, user }: Desk, message: Incoming): string {
  const { direct, author, place } = message;
  return user?.(message) ?? `${id}/${direct ? author.id : place.channel}`;
}

// Finds what to save of something that arrived, or nothing if it is not for the agent.
export async function route(
  desk: Desk,
  { when = meant, per }: Rules,
  arrival: Incoming | Click,
): Promise<Omit<Item, 'key'> | undefined> {
  const time = Date.now();
  if (arrival.type === 'click') {
    const found = await pressed(desk, arrival);
    return found && { arrival, thread: found.ticket.thread, place: found.ticket.place, time };
  }
  const place = placeof(arrival, per);
  const thread = nameof(desk.id, place);
  if (when(arrival)) {
    return { arrival, thread, place, time };
  }
  if (arrival.author.bot === true) {
    return undefined;
  }
  // People do not name the bot when they reply to its question.
  const ticket = await questions(desk, thread, new AbortController().signal).open();
  return ticket?.choices.length === 0 ? { arrival, thread, place, time, only: true } : undefined;
}
