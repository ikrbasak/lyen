import type { App, Talkers, Tools } from '@lyen/core';
import { createBell } from '#src/bell';
import { createBox } from '#src/bridge/box';
import { deskof } from '#src/bridge/desk';
import type { LooseChat } from '#src/bridge/desk';
import type { Chat, ChatOptions, Speaker } from '#src/bridge/options';
import { route } from '#src/bridge/route';
import { startworker } from '#src/bridge/worker';
import type { Shop } from '#src/bridge/worker';
import { RequestError } from '#src/error';
import type { Received } from '#src/platform';

const cfg = { failed: 500 } as const;

/** The part of the context that one agent needs. */
type Own<TContext, TTool extends Tools<never>[string]> = Pick<
  TContext,
  keyof TContext & TTool['needs'][number]
>;

/**
 * Lets an agent of an app talk to people on a chat platform. Each thread, direct chat or channel is
 * a conversation of `app.say`, so the agent needs a memory and the app a worker.
 *
 * Messages are saved in `store` before the platform gets an answer, and are kept there until the
 * agent has answered, so any process can go on after a crash.
 *
 * @param app - The running app.
 * @param agent - The key of the agent.
 * @param opts - The platform, who may approve, and how messages become conversations.
 * @returns The chat. Give it requests with `respond`, and start it with `work`.
 *
 * @example
 * ```ts
 * const chat = createChat(app, 'helper', {
 *   id: 'team',
 *   name: 'Team chat',
 *   description: 'Answers in Slack',
 *   platform: slack({ token: env.token, secret: env.secret, bot: 'U0LAN0Z89' }),
 *   store,
 *   log,
 *   allow: ({ author }) => admins.has(author.id),
 * });
 * chat.work();
 * server.post('/slack', async (ctx) => chat.respond(ctx.req.raw));
 * ```
 */
export function createChat<TTools extends Tools<never>, TContext, TName extends Talkers<TTools>>(
  app: App<TTools, TContext>,
  agent: TName,
  opts: ChatOptions<Own<TContext, TTools[TName]>>,
): Chat;
export function createChat(app: Speaker, agent: string, opts: LooseChat): Chat {
  const desk = deskof(app, agent, opts);
  const { store, id, platform, log } = desk;
  const box = createBox(store, id);
  const bell = createBell();

  async function arrive(list: Received['list']): Promise<void> {
    for (const arrival of list) {
      const item = await route(desk, opts, arrival);
      if (item) {
        await box.keep(item);
        bell.ring();
      }
    }
  }
  const shop: Shop = { desk, box, bell, arrive };
  const res: Chat = {
    respond: async (request) => {
      try {
        const { list, reply } = await platform.receive(request);
        await arrive(list);
        if (reply instanceof Response) {
          return reply;
        }
        return reply === undefined ? new Response() : Response.json(reply);
      } catch (error) {
        if (error instanceof RequestError) {
          log.warn({ err: error }, 'A request to a chat was refused');
          return new Response(undefined, { status: error.status });
        }
        // The platform sends it again.
        log.error({ err: error }, 'A message could not be saved');
        return new Response(undefined, { status: cfg.failed });
      }
    },
    work: (more) => startworker(shop, more),
    prune: async ({ age }) => box.prune(age),
  };
  return res;
}
