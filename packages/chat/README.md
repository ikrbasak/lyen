# @lyen/chat

> [!WARNING]
> Lyen is in early alpha. Anything can change without notice, and it has not been proven in production yet.

Let the agents of a [Lyen](https://github.com/ikrbasak/lyen) app talk to people on Slack, Discord and Telegram.

```sh
pnpm add @lyen/chat
```

```ts
import { createChat, slack } from '@lyen/chat';

const chat = createChat(app, 'helper', {
  id: 'team',
  name: 'Team chat',
  description: 'Answers in our Slack',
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

## Discord

```ts
const platform = discord({ token: env.token, bot: '1187654321098765432' });
```

1. Create an application with a bot, and invite it with the permissions "View Channels", "Send Messages", "Create Public Threads", "Send Messages in Threads" and "Read Message History".
2. Messages come over a connection that `chat.work` holds open, so no address is needed. Clicks come over it too. If you set an "Interactions Endpoint URL", point it to `chat.respond` and pass the public key as `key`.
3. For the text of messages that do not name the bot, turn on the "Message Content Intent" and pass `all: true`. A reply in a channel to a question without buttons needs it.

Every process with `chat.work` holds a connection, so that there is no gap when one stops. Discord allows 1000 new ones a day. Bots in more than 2500 servers need sharding, which is not there yet.

## Telegram

```ts
const platform = telegram({ token: env.token, secret: env.secret, bot: 'my_bot' });
```

Call `setWebhook` once, with the address, a `secret_token` and `allowed_updates: ['message', 'callback_query']`. A group is one conversation, and so is each topic in it. In a group the bot only gets messages that name it or reply to it, unless you turn off its privacy mode.

## Another platform

Write a `Platform`: `receive` checks and reads a request, and `send` writes a message. All else is optional, such as `edit`, without which answers come whole. Throw a `PlatformError` with the right `reason`, so that the chat knows whether to wait, try again or give up. `limit`, `url` and `fetch` make it easy to test.

## When something fails

- A message is saved before the platform gets an answer. It stays in `store` until the agent has answered, so any process goes on after a crash. If it cannot be saved, `respond` returns a 500, and Slack and Telegram send it again.
- Each conversation is looked after by one process at a time. Another takes over after `lease`, 30 seconds by default.
- The chat waits when the platform says that there were too many requests, and tries again when it is down, from after a second up to every minute.
- A question that is answered elsewhere, for example with `app.answer` in your own page, is noticed within the time it has been open, and after an hour at most.
- Call `chat.prune({ age })` from time to time. It forgets which messages were answered.

**Can an answer come twice?** Not from a message that the platform sends twice. But if a process dies between writing an answer and noting it, only the platform can tell:

| Platform | After such a crash                                                                               |
| -------- | ------------------------------------------------------------------------------------------------ |
| Slack    | The message is looked for in the history, by a hidden key. This needs the history scopes.        |
| Discord  | Discord itself refuses to write it again, but only for a few minutes. After that it comes twice. |
| Telegram | Nobody can tell, so one message can come twice.                                                  |

If a process dies while it passes on the answer to a question, the question is asked again. A message that Discord sends while no process is connected is lost, unless one connects again within a short time.

## What you must check yourself

- **Who may talk.** Everyone who can write to the bot can use the agent. Use `when` to leave out people, for example guests or people of other companies in a shared channel.
- **What the agent may do.** In a group, all of them steer the same run. Set `approve` on tools that change something, and take the customer from `context`, never from the text.
- **How much.** Set a `limit` on the agent. A request can have at most 1 MB, but nothing limits how often someone writes.
- **What it writes.** It cannot call everyone in a channel, but it can name people, and it can write links that mislead. Use a guard on the output if that matters.
- **Old requests.** Those of Slack and Discord count for five minutes. Telegram does not sign the time, so keep its secret safe.
