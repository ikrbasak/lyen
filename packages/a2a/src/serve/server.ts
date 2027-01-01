import { createHash } from 'node:crypto';
import type { App, Talkers, Tools } from '@lyen/core';
import type { Data } from '#src/data';
import { answer } from '#src/serve/answer';
import { deskof } from '#src/serve/desk';
import type { Desk } from '#src/serve/desk';
import { FaultError } from '#src/serve/fault';
import type { Own, Runner, Server, Settings } from '#src/serve/options';
import { offered, work } from '#src/serve/push';
import { forget, tasks } from '#src/serve/tasks';
import type { Task } from '#src/serve/tasks';
import { look } from '#src/serve/view';
import { binding, isover, version as protocol } from '#src/wire';

const cfg = { age: 3600, same: 304 } as const;

function cardof(opts: Settings & { readonly files: readonly string[] }): Data {
  const { id, name, description, version = '1.0.0', url, files, provider, security, push } = opts;
  const { skills = [{ id, name, description, tags: [] }] } = opts;
  return {
    name,
    description,
    version,
    supportedInterfaces: [{ url, protocolBinding: binding, protocolVersion: protocol }],
    capabilities: {
      streaming: true,
      pushNotifications: push !== undefined,
      extendedAgentCard: false,
    },
    defaultInputModes: ['text/plain', 'application/json', ...files],
    defaultOutputModes: ['text/plain', 'application/json'],
    skills,
    ...(provider && { provider }),
    ...(security && {
      securitySchemes: security.schemes,
      securityRequirements: security.requirements,
    }),
  };
}

// Whether nobody waits for a task any more.
async function isdone(desk: Desk, task: Task): Promise<boolean> {
  try {
    const { state } = await look(desk, task);
    return isover(state) || task.queued !== true;
  } catch (error) {
    if (error instanceof FaultError) {
      return true;
    }
    throw error;
  }
}

/**
 * Lets agents of any framework use an agent of your app, over version 1.0 of the A2A protocol. Each
 * message becomes a run of `app.queue`, so the app needs a worker, and tasks go on after a restart.
 * With a memory, the agent remembers a conversation of the caller.
 *
 * It starts nothing. Connect `fetch` and `describe` to your own web server, `fetch` after your own
 * sign-in. Throws if the address or a host is not valid.
 *
 * @param app - The running app.
 * @param agent - The key of the agent.
 * @param opts - How others see it, and what they may do.
 * @returns The server.
 *
 * @example
 * ```ts
 * const server = createServer(app, 'support', {
 *   id: 'support',
 *   name: 'Support',
 *   description: 'Answers questions about orders',
 *   url: 'https://shop.example/a2a',
 *   store,
 *   log,
 * });
 * hono.get('/.well-known/agent-card.json', (c) => server.describe(c.req.raw));
 * hono.post('/a2a', async (c) => server.fetch(c.req.raw, { caller: c.get('partner') }));
 * ```
 */
export function createServer<TTools extends Tools<never>, TContext, TName extends Talkers<TTools>>(
  app: App<TTools, TContext>,
  agent: TName,
  opts: Settings,
): Server<Own<TContext, TTools[TName]>>;
export function createServer(app: Runner, agent: string, opts: Settings): Server<Data> {
  const desk = deskof(app, agent, opts);
  if (!URL.canParse(opts.url)) {
    throw new Error(`"${opts.url}" is not an address`);
  }
  if (opts.push) {
    // A host that is not valid is found now, and not with the first caller.
    offered(desk);
  }
  const card = cardof(desk.opts);
  const text = JSON.stringify(card);
  const etag = `"${createHash('sha256').update(text).digest('base64url')}"`;
  const res: Server<Data> = {
    card,
    describe: (request) => {
      const headers = { etag, 'cache-control': `public, max-age=${cfg.age}` };
      return request?.headers.get('if-none-match') === etag
        ? new Response(undefined, { status: cfg.same, headers })
        : new Response(text, { headers: { ...headers, 'content-type': 'application/json' } });
    },
    fetch: async (request, { caller, context }) => {
      // A caller without types can pass anything, and all of them would share their tasks.
      if (typeof caller !== 'string' || caller === '') {
        throw new TypeError('`fetch` needs to know the `caller`');
      }
      return answer(desk, request, { caller, context });
    },
    work: (more) => work(desk, more),
    prune: async ({ age }) => {
      const until = Date.now() - age;
      let count = 0;
      for await (const task of tasks(desk)) {
        if (task.time <= until && (await isdone(desk, task))) {
          await forget(desk, task);
          count += 1;
        }
      }
      return count;
    },
  };
  return res;
}
