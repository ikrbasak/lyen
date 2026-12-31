import { list, part, size, text } from '#src/data';
import type { Data } from '#src/data';
import type { Attachment, Click, Incoming, Person } from '#src/platform';

// https://core.telegram.org/bots/api#user
function person(user: Data): Person {
  const name = [text(user, 'first_name'), text(user, 'last_name')].join(' ').trim();
  return {
    id: text(user, 'id'),
    ...(name !== '' && { name }),
    ...(user.is_bot === true && { bot: true }),
  };
}

function filesof(data: Data): readonly Attachment[] {
  const file = part(data, 'document');
  // The same picture in several sizes, the largest last.
  const photo = list(data, 'photo').at(-1);
  return [
    ...(photo ? [{ ...photo, file_name: 'photo.jpg', mime_type: 'image/jpeg' }] : []),
    ...(text(file, 'file_id') === '' ? [] : [file]),
  ].map((item) => ({
    id: text(item, 'file_id'),
    name: text(item, 'file_name'),
    media: text(item, 'mime_type'),
    size: size(item, 'file_size'),
  }));
}

// Whether a message names the bot, or is a reply to it.
// https://core.telegram.org/bots/api#messageentity
function named(data: Data, source: string, { id, name }: Bot): boolean {
  const all = [...list(data, 'entities'), ...list(data, 'caption_entities')];
  return (
    text(part(part(data, 'reply_to_message'), 'from'), 'id') === id ||
    all.some((entity) => {
      const from = size(entity, 'offset');
      const word = source.slice(from, from + size(entity, 'length')).toLowerCase();
      return ['mention', 'bot_command'].includes(text(entity, 'type')) && word.endsWith(`@${name}`);
    })
  );
}

/** The bot: its id, and its name in lowercase without `@`. */
export type Bot = { readonly id: string; readonly name: string };

// https://core.telegram.org/bots/api#message
export function message(data: Data, bot: Bot): Incoming | undefined {
  const chat = part(data, 'chat');
  const [id, channel] = [text(data, 'message_id'), text(chat, 'id')];
  const author = person(part(data, 'from'));
  const source = text(data, 'text') || text(data, 'caption');
  const files = filesof(data);
  // All others say that someone joined, or that a title was changed.
  const said = source !== '' || files.length > 0;
  if (!said || [id, channel, author.id].includes('') || author.id === bot.id) {
    return undefined;
  }
  const thread = data.is_topic_message === true ? text(data, 'message_thread_id') : '';
  return {
    type: 'message',
    id,
    place: { channel, ...(thread !== '' && { thread }) },
    author,
    text: source,
    direct: chat.type === 'private',
    mentioned: named(data, source, bot),
    files,
  };
}

// https://core.telegram.org/bots/api#callbackquery
export function clicks(query: Data): readonly Click[] {
  const [id, value] = [text(query, 'id'), text(query, 'data')];
  const author = person(part(query, 'from'));
  return [id, value, author.id].includes('') ? [] : [{ type: 'click', id, author, value }];
}
