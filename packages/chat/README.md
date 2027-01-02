# @lyen/chat

> [!WARNING]
> Lyen is in active development and not ready for production workloads yet. Anything can change without notice.

Let the agents of a [Lyen](https://github.com/ikrbasak/lyen) app talk to people on Slack, Microsoft Teams, Discord, Telegram and WhatsApp.

```sh
pnpm add @lyen/chat
```

```ts
import { createChat, slack } from '@lyen/chat';

const chat = createChat(app, 'helper', {
  id: 'team',
  name: 'Team chat',
  description: 'Answers in Slack',
  platform: slack({ token: env.token, secret: env.secret, bot: 'U0LAN0Z89' }),
  store,
  log,
  allow: ({ author }) => admins.has(author.id),
});

// In your own web server, with the raw request:
hono.post('/slack', async (c) => chat.respond(c.req.raw));

// In one or more processes, next to a worker of the app:
app.work();
const worker = chat.work();
process.once('SIGTERM', async () => worker.stop());
```

The agent needs a `memory`, because each thread, direct chat or channel is a conversation of `app.say`. `store` is the one of the app. If the agent needs a `context`, `createChat` asks for a function that makes it from a message, and does not compile without.

People see an answer while it is written. A long one is split into several messages, and blocks of code stay whole. If a run fails, people only see `words.failed`, and the log has the error.

**No platform has been tried with a real account yet.** The tests use local servers that were written from the official docs. Try yours in a test workspace first. For Teams, the docs leave three things open: whether pictures need another host in `files`, whether the buttons of a question go away after the answer (an old button does nothing either way), and whether a message comes again after an error.

## Which messages

- By default the agent answers direct messages, and in a group only those that name it. `when` decides otherwise. The bot never gets its own messages, and by default none of other bots.
- Outside of direct chats, each message opens a thread, which is one conversation. With `per: 'channel'`, a channel is one conversation.
- A conversation has the memory of one `user`: the person in a direct chat, and the channel in others. **What the agent remembers of a channel, everyone in it can ask for.** Return another `user` if you need to, but always the same one for a conversation.
- A message that comes while the agent works joins its run. `busy` changes that, as in `app.say`.
- Messages that are changed or deleted later are ignored.

In a group, the model gets each message as JSON with the id and the name of who wrote it. So nobody can write a text that looks like one of someone else. Anyone can choose any name, so decide by the id, also in your instructions.

## Approvals and questions

When a run waits for a person, its question appears in the chat. An approval shows the tool and its input, with two buttons. A message such as "yes" is never an approval.

A question that you `ask` is shown as text, and the next message of someone who is allowed to is the answer. With `{ text, choices: ['S', 'M'] }` it has buttons, and the answer is one of the texts. Return a `View` from `ask` for another look or other values.

`allow` decides who may answer, for each click and each reply. It has no default: **everyone in a channel sees the buttons, and `allow` is all that protects them.** `own` says whether the person wrote one of the messages that the run works on.

A click counts for one pause of one run. An old one, or a second one, does nothing.

## Files

PNG, JPEG, GIF, WebP and PDF files reach the model, up to 5 of each message with at most 5 MB each. Change that with `files`. The model learns of those that are left out. Files are loaded only from the platform's own hosts, and no redirect is followed.

## Slack

1. Create an app with the bot scopes `chat:write`, `app_mentions:read`, `im:history`, `channels:history`, `groups:history`, `files:read` and `users:read`.
2. Under "Event Subscriptions", set the address where you call `chat.respond`, and add the bot events `app_mention`, `message.im`, `message.channels` and `message.groups`.
3. Under "Interactivity", set the same address.
4. Pass the bot token, the signing secret, and the `user_id` that `auth.test` returns for the token.

One `slack()` is for one workspace. Without the history scopes, a crash can make an answer come twice, and people must name the bot to reply to a question. Previews of links are off, because they would tell the server of a link what a model wrote into it.

## Microsoft Teams

```ts
const platform = teams({ id: env.id, secret: env.secret, tenant: env.tenant });
```

1. Register an app for a single tenant in Microsoft Entra, and make a client secret.
2. Create an Azure Bot with this app, turn on the channel "Microsoft Teams", and set the address where you call `chat.respond` as its messaging endpoint.
3. Put the bot into an app package for Teams, with the scopes `personal`, `team` and `groupChat`, and install it.

`tenant` is the id of the tenant, and not its domain. Messages of other tenants are left out. An old bot for several tenants has `tenant: 'botframework.com'`, and then everyone who can install it can write to it. The `id` of a person is the object id in the directory.

In a channel, people must name the bot, also to reply to a question without buttons. Pictures reach the model, but documents do not: the model learns that there was one. A government cloud needs other addresses, in `login`, `keys` and `files`.

## Discord

```ts
const platform = discord({ token: env.token, bot: '1187654321098765432' });
```

1. Create an application with a bot, and invite it with the permissions "View Channels", "Send Messages", "Create Public Threads", "Send Messages in Threads" and "Read Message History".
2. Messages come over a connection that `chat.work` holds open, so no address is needed. Clicks come over it too. If you set an "Interactions Endpoint URL", point it to `chat.respond` and pass the public key as `key`.
3. For the text of messages that do not name the bot, turn on the "Message Content Intent" and pass `all: true`. A reply in a channel to a question without buttons needs it.

Every process with `chat.work` holds a connection, so that there is no gap when one stops. Discord allows 1000 new ones a day, and takes the token away from a bot that begins more. So when 10 are left, no new one is begun until the day is over, and the log says so.

A connection is for 2500 servers at most. Discord says how many a bot needs, and by default each process holds all of them. If the bot gets too large while it runs, the connections are made again with the new number. Spread them over processes when one is not enough:

```ts
const platform = discord({
  ...rest,
  shards: { count: 32, own: [0, 1, 2, 3] },
});
```

Every number from 0 to below `count` must be in some process, or the servers of that part get no answers. Direct messages come to 0. Connections begin one after the other, about 5 seconds apart, unless Discord allows more at once. A process does not know of the others, so start them one by one.

## Telegram

```ts
const platform = telegram({ token: env.token, secret: env.secret, bot: 'my_bot' });
```

Call `setWebhook` once, with the address, a `secret_token` and `allowed_updates: ['message', 'callback_query']`. A group is one conversation, and so is each topic in it. In a group the bot only gets messages that name it or reply to it, unless you turn off its privacy mode.

## WhatsApp

```ts
const platform = whatsapp({
  token: env.token,
  secret: env.secret,
  verify: env.verify,
  number: '106540352242922',
});
```

1. Create an app of Meta with WhatsApp, and a system user with a token that has the permission `whatsapp_business_messaging`.
2. Set the address where you call `chat.respond` as the webhook, with a verify token of your choice, and subscribe to `messages`. The address must answer `GET` and `POST`.
3. Pass the token, the app secret, the verify token, and the id of the phone number, which is not the number itself.

- All chats are direct. Messages in groups are left out.
- A message cannot be changed, so answers come whole. Until then, people see that the agent is typing, for 25 seconds at most.
- The bot can write only within 24 hours after the last message of a person. What comes later is refused with the error 131047, for example when an approval takes two days. It is logged, and nobody sees it in the chat.
- WhatsApp also reports later that a message did not arrive. These reports are not read.
- A question can have up to 10 answers: three short ones are buttons, and more or longer ones are a list. `choose` is the label that opens it.
- `author.id` is the id that Meta gives a person for your business, or the phone number if there is none. `author.phone` is the number, if Meta tells it. The model does not get it from here.
- Meta sends a message again for up to 7 days, so call `chat.prune` with an `age` of at least 8 days.

## Another platform

Write a `Platform`: `receive` checks and reads a request, and `send` writes a message. All else is optional, such as `edit`, without which answers come whole. Throw a `PlatformError` with the right `reason`, so that the chat knows whether to wait, try again or give up. `limit`, `url` and `fetch` make it easy to test.

## When something fails

- A message is saved before the platform gets an answer. It stays in `store` until the agent has answered, so any process goes on after a crash. If it cannot be saved, `respond` returns a 500, and Slack, Telegram and WhatsApp send it again. Microsoft does not say whether Teams does.
- Each conversation is looked after by one process at a time. Another takes over after `lease`, 30 seconds by default.
- The chat waits when the platform says that there were too many requests, and tries again when it is down, from after a second up to every minute.
- A question that is answered elsewhere, for example with `app.answer` in your own page, is noticed within the time it has been open, and after an hour at most.
- Call `chat.prune({ age })` from time to time. It forgets which messages were answered.

**Can an answer come twice?** Not from a message that the platform sends twice. But if a process dies between writing an answer and noting it, only the platform can tell:

| Platform                  | After such a crash                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| Slack                     | The message is looked for in the history, by a hidden key. This needs the history scopes.        |
| Discord                   | Discord itself refuses to write it again, but only for a few minutes. After that it comes twice. |
| Telegram, Teams, WhatsApp | Nobody can tell, so one message can come twice.                                                  |

If a process dies while it passes on the answer to a question, the question is asked again. A message that Discord sends while no process is connected is lost, unless one connects again within a short time.

## What you must check yourself

- **Who may talk.** Everyone who can write to the bot can use the agent. Use `when` to leave out people, for example guests or people of other companies in a shared channel.
- **What the agent may do.** In a group, all of them steer the same run. Set `approve` on tools that change something, and take the customer from `context`, never from the text.
- **How much.** Set a `limit` on the agent. A request can have at most 1 MB, or 3 MB from WhatsApp, but nothing limits how often someone writes.
- **What it writes.** It cannot call everyone in a channel, but it can name people, and it can write links that mislead. Use a guard on the output if that matters.
- **Old requests.** Those of Slack and Discord count for five minutes. A token of Teams counts until it ends. Telegram and WhatsApp have no such limit, so keep the secrets safe, and use HTTPS. A message that is sent again does nothing, until `prune` forgets it.
