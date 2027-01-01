import { list, part, text } from '#src/data';
import type { Data } from '#src/data';
import type { Attachment, Click, Incoming, Person, Place } from '#src/platform';

const cfg = {
  thread: ';messageid=',
  file: 'application/vnd.microsoft.teams.file.download.info',
  bot: '28:',
} as const;

// The id in the directory is the same for every bot, and it is the one that admins know.
function personof(from: Data): Person {
  const [own, name] = [text(from, 'id'), text(from, 'name')];
  return {
    id: text(from, 'aadObjectId') || own,
    ...(name !== '' && { name }),
    ...((from.role === 'bot' || own.startsWith(cfg.bot)) && { bot: true }),
  };
}

// A document has no address, because loading one needs a certificate. The model learns of it.
function fileof(data: Data): readonly Attachment[] {
  const media = text(data, 'contentType').toLowerCase();
  const [url, name] = [text(data, 'contentUrl'), text(data, 'name')];
  if (media.startsWith('image/')) {
    return [{ id: url, name: name === '' ? 'image' : name, media, size: 0, url }];
  }
  return media === cfg.file
    ? [{ id: text(part(data, 'content'), 'uniqueId'), name, media, size: 0 }]
    : [];
}

// Takes the name of the bot out of a text, and the signs around other names.
// https://learn.microsoft.com/microsoftteams/platform/bots/how-to/conversations/channel-and-group-conversations
function plain(source: string, own: readonly string[]): string {
  let rest = source;
  for (const mention of own) {
    rest = rest.replace(mention, '');
  }
  return rest
    .replaceAll(/<at(?: [^>]*)?>(?<name>[^<]*)<\/at>/gu, '@$<name>')
    .replaceAll(/\u00A0|&nbsp;/gu, ' ')
    .trim();
}

function placeof(activity: Data): Place {
  const id = text(part(activity, 'conversation'), 'id');
  // In a channel, the id of the conversation also names the thread.
  const [channel = '', thread] = id.split(cfg.thread);
  const url = text(activity, 'serviceUrl');
  return { channel, ...(thread !== undefined && { thread }), ...(url !== '' && { url }) };
}

// The id of a conversation, as the address of a request needs it.
export function spotof({ channel, thread }: Place): string {
  return encodeURIComponent(thread === undefined ? channel : `${channel}${cfg.thread}${thread}`);
}

// https://learn.microsoft.com/microsoftteams/platform/bots/how-to/conversations/conversation-messages
export function message(activity: Data): Incoming | undefined {
  const [from, bot] = [part(activity, 'from'), text(part(activity, 'recipient'), 'id')];
  const id = text(activity, 'id');
  const { channel, thread, url } = placeof(activity);
  const author = personof(from);
  if ([id, channel, author.id].includes('') || text(from, 'id') === bot) {
    return undefined;
  }
  const own = list(activity, 'entities').filter(
    (entity) =>
      text(entity, 'type').toLowerCase() === 'mention' &&
      text(part(entity, 'mentioned'), 'id') === bot,
  );
  const source = plain(
    text(activity, 'text'),
    own.map((entity) => text(entity, 'text')),
  );
  const files = list(activity, 'attachments').flatMap((data) => fileof(data));
  if (source === '' && files.length === 0 && own.length === 0) {
    return undefined;
  }
  // The first message of a thread already has the id of the thread, which is its own.
  const first = thread === id;
  return {
    type: 'message',
    id,
    place: {
      channel,
      ...(thread !== undefined && !first && { thread }),
      ...(url !== undefined && { url }),
    },
    author,
    text: source,
    direct: text(part(activity, 'conversation'), 'conversationType') === 'personal',
    mentioned: own.length > 0,
    ...(first && { root: id }),
    files,
  };
}

// https://learn.microsoft.com/adaptive-cards/authoring-cards/universal-action-model
export function clicks(activity: Data): readonly Click[] {
  const author = personof(part(activity, 'from'));
  const action = part(part(activity, 'value'), 'action');
  const value = text(part(action, 'data'), 'value');
  const id = text(activity, 'id') || `${value}-${author.id}`;
  return value === '' || author.id === '' ? [] : [{ type: 'click', id, author, value }];
}
