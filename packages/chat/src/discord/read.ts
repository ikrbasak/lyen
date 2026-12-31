import { list, part, size, text } from '#src/data';
import type { Data } from '#src/data';
import type { Attachment, Click, Incoming, Person } from '#src/platform';

const cfg = {
  // https://docs.discord.com/developers/resources/message#message-object-message-types
  kinds: { default: 0, reply: 19 },
  // https://docs.discord.com/developers/resources/channel#channel-object-channel-types
  threads: { least: 10, most: 12 },
  component: 3,
} as const;

function person(user: Data): Person {
  const shown = text(user, 'global_name');
  const name = shown === '' ? text(user, 'username') : shown;
  return {
    id: text(user, 'id'),
    ...(name !== '' && { name }),
    ...(user.bot === true && { bot: true }),
  };
}

function fileof(file: Data): Attachment {
  return {
    id: text(file, 'id'),
    name: text(file, 'filename'),
    media: text(file, 'content_type').split(';')[0] ?? '',
    size: size(file, 'size'),
    url: text(file, 'url'),
  };
}

// Whether a number of a channel type stands for a thread.
export function isthread(type: unknown): boolean {
  return typeof type === 'number' && type >= cfg.threads.least && type <= cfg.threads.most;
}

// Reads a message, unless it is of another kind or by the bot itself.
// https://docs.discord.com/developers/events/gateway-events#message-create
export function message(data: Data, bot: string, inside: boolean): Incoming | undefined {
  const { kinds } = cfg;
  const [id, channel] = [text(data, 'id'), text(data, 'channel_id')];
  const hooked = text(data, 'webhook_id') !== '';
  const author = { ...person(part(data, 'author')), ...(hooked && { bot: true }) };
  const known = data.type === kinds.default || data.type === kinds.reply;
  if (!known || [id, channel, author.id].includes('') || author.id === bot) {
    return undefined;
  }
  const direct = text(data, 'guild_id') === '';
  const names = new Map(list(data, 'mentions').map((user) => [text(user, 'id'), person(user)]));
  const source = text(data, 'content')
    .replace(new RegExp(String.raw`^\s*<@!?${RegExp.escape(bot)}>[,:]?\s*`, 'u'), '')
    .replaceAll(/<@!?(?<id>\d+)>/gu, (_all, user: string) => `@${names.get(user)?.name ?? user}`);
  return {
    type: 'message',
    id,
    // A thread is a channel too, so it is enough to know its id.
    place: { channel, ...(inside && { thread: channel }) },
    author,
    text: source,
    direct,
    mentioned: names.has(bot),
    // A thread gets the id of the message that it is started from.
    ...(!direct && !inside && { root: id }),
    files: list(data, 'attachments').map((file) => fileof(file)),
  };
}

// https://docs.discord.com/developers/interactions/receiving-and-responding#interaction-object
export function clicks(data: Data): readonly Click[] {
  const member = part(part(data, 'member'), 'user');
  const author = person(text(member, 'id') === '' ? part(data, 'user') : member);
  if (data.type !== cfg.component || author.id === '') {
    return [];
  }
  const value = text(part(data, 'data'), 'custom_id');
  return [{ type: 'click', id: text(data, 'id'), author, value }];
}
