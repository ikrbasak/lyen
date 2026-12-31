import { list, part, size, text } from '#src/data';
import type { Data } from '#src/data';
import type { Attachment, Click, Incoming } from '#src/platform';

const kinds = new Set(['message', 'app_mention']);
// All others tell of changes, or were not written by a person.
const written = new Set(['', 'file_share', 'thread_broadcast', 'me_message', 'bot_message']);

const signs: Readonly<Record<string, string>> = { '&lt;': '<', '&gt;': '>', '&amp;': '&' };

// Turns Slack's markup for links and names into plain text.
// https://docs.slack.dev/messaging/formatting-message-text#advanced
function plain(source: string, bot: string): string {
  return source
    .replace(new RegExp(String.raw`^\s*<@${RegExp.escape(bot)}(?:\|[^>]*)?>[,:]?\s*`, 'u'), '')
    .replaceAll(
      /<(?<sign>[@#!]?)(?<id>[^|>]*)(?:\|(?<label>[^>]*))?>/gu,
      (_all, sign: string, id: string, label: string | undefined = '') => {
        if (sign !== '') {
          return (sign === '#' ? '#' : '@') + (label === '' ? id : label.replace(/^@/u, ''));
        }
        return label === '' || label === id ? id : `${label} (${id})`;
      },
    )
    .replaceAll(/&(?:lt|gt|amp);/gu, (sign) => signs[sign] ?? sign);
}

function fileof(file: Data): Attachment {
  const url = text(file, 'url_private');
  const kept = file.is_external !== true && url !== '';
  return {
    id: text(file, 'id'),
    name: text(file, 'name'),
    media: text(file, 'mimetype'),
    size: size(file, 'size'),
    ...(kept && { url }),
  };
}

// Reads the event of a message, unless it is of another kind or by the bot itself.
// https://docs.slack.dev/reference/events/message
export function message(event: Data, bot: string): Incoming | undefined {
  const [type, id, channel, user] = [
    text(event, 'type'),
    text(event, 'ts'),
    text(event, 'channel'),
    text(event, 'user'),
  ];
  const known = kinds.has(type) && written.has(text(event, 'subtype'));
  const author = user === '' ? text(event, 'bot_id') : user;
  if (!known || event.hidden === true || [id, channel, author].includes('') || user === bot) {
    return undefined;
  }
  const source = text(event, 'text');
  const thread = text(event, 'thread_ts');
  return {
    type: 'message',
    id,
    place: { channel, ...(thread !== '' && { thread }) },
    author: { id: author, ...(text(event, 'bot_id') !== '' && { bot: true }) },
    text: plain(source, bot),
    direct: text(event, 'channel_type') === 'im',
    mentioned: type === 'app_mention' || source.includes(`<@${bot}>`),
    root: id,
    files: list(event, 'files').map((file) => fileof(file)),
  };
}

// https://docs.slack.dev/reference/interaction-payloads/block_actions-payload
export function clicks(payload: Data): readonly Click[] {
  const user = part(payload, 'user');
  const name = text(user, 'name') === '' ? text(user, 'username') : text(user, 'name');
  const author = { id: text(user, 'id'), ...(name !== '' && { name }) };
  if (payload.type !== 'block_actions' || author.id === '') {
    return [];
  }
  return list(payload, 'actions').map((action) => ({
    type: 'click',
    id: `${text(action, 'action_ts')}-${author.id}`,
    author,
    value: text(action, 'value'),
  }));
}
