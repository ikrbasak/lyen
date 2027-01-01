import { list, part, text } from '#src/data';
import type { Data } from '#src/data';
import type { Attachment, Click, Incoming, Person } from '#src/platform';

const files = ['image', 'document', 'audio', 'video', 'sticker'] as const;

// The id for the business comes first, because it is always there. The number is missing if the
// person has a username and did not write for a while.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids
function personof(data: Data, contacts: readonly Data[]): Person {
  const [own, phone] = [text(data, 'from_user_id'), text(data, 'from')];
  const contact = contacts.find(
    (one) =>
      (own !== '' && text(one, 'user_id') === own) ||
      (phone !== '' && text(one, 'wa_id') === phone),
  );
  const name = text(part(contact, 'profile'), 'name');
  return {
    id: own === '' ? phone : own,
    ...(name !== '' && { name }),
    ...(phone !== '' && { phone }),
  };
}

function fileof(data: Data, type: string): readonly Attachment[] {
  const file = part(data, type);
  const id = text(file, 'id');
  const name = text(file, 'filename');
  // Such as `audio/ogg; codecs=opus`.
  const media = text(file, 'mime_type').split(';')[0]?.trim() ?? '';
  return id === '' ? [] : [{ id, name: name === '' ? type : name, media, size: 0 }];
}

// https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks/components
function message(data: Data, contacts: readonly Data[]): readonly (Incoming | Click)[] {
  const [id, type] = [text(data, 'id'), text(data, 'type')];
  const author = personof(data, contacts);
  // A group has no buttons, so nobody could approve anything. And it must not pass for a direct chat.
  if (id === '' || author.id === '' || text(data, 'group_id') !== '') {
    return [];
  }
  if (type === 'interactive') {
    const inner = part(data, 'interactive');
    const value = text(part(inner, 'button_reply'), 'id') || text(part(inner, 'list_reply'), 'id');
    return value === '' ? [] : [{ type: 'click', id, author, value }];
  }
  const attached = files.flatMap((kind) => (kind === type ? fileof(data, kind) : []));
  const source =
    type === 'text'
      ? text(part(data, 'text'), 'body')
      : text(part(data, type), 'caption') || text(part(data, 'button'), 'text');
  // All others are reactions, places, or changes of what was said.
  if (source === '' && attached.length === 0) {
    return [];
  }
  const time = text(data, 'timestamp');
  return [
    {
      type: 'message',
      id,
      ...(time !== '' && { time }),
      place: { channel: author.id },
      author,
      text: source,
      direct: true,
      mentioned: false,
      files: attached,
    },
  ];
}

// Reads all messages to one number. An app can have several numbers, with the same address.
export function messages(data: Data, number: string): readonly (Incoming | Click)[] {
  return list(data, 'entry')
    .flatMap((entry) => list(entry, 'changes'))
    .filter((change) => change.field === 'messages')
    .map((change) => part(change, 'value'))
    .filter((value) => text(part(value, 'metadata'), 'phone_number_id') === number)
    .flatMap((value) =>
      list(value, 'messages').flatMap((one) => message(one, list(value, 'contacts'))),
    );
}
