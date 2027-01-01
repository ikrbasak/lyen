import { PassThrough, Readable, Writable } from 'node:stream';
import { PROTOCOL_VERSION, client, methods, ndJsonStream } from '@agentclientprotocol/sdk';
import type {
  ClientContext,
  PromptResponse,
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
} from '@agentclientprotocol/sdk';
import { onTestFinished } from 'vitest';
import type { Connection } from '#src/index';
import type { Site } from '#test/app';

type Permit = (request: RequestPermissionRequest) => Promise<RequestPermissionResponse>;

/** An editor that uses the official SDK. */
export type Editor = {
  readonly agent: ClientContext;
  readonly updates: readonly SessionUpdate[];
  /** What it was asked to allow. */
  readonly asked: readonly RequestPermissionRequest[];
  /** Resolves at the next update of one kind. */
  readonly next: (kind: SessionUpdate['sessionUpdate']) => Promise<unknown>;
  /** Opens a session. */
  readonly open: (cwd?: string) => Promise<string>;
  readonly say: (sessionId: string, text: string) => Promise<PromptResponse>;
  /** What the agent wrote until now. */
  readonly said: () => string;
  /** Closes the connection, and waits until the server is done. */
  readonly quit: () => Promise<void>;
};

export type Choice = 'allow' | 'reject' | 'cancelled';

export function choose(choice: Choice): Permit {
  return async () => ({
    outcome:
      choice === 'cancelled' ? { outcome: choice } : { outcome: 'selected', optionId: choice },
  });
}

export async function edit(
  { server }: Site,
  permit: Permit = choose('allow'),
  more: Partial<Connection> = {},
): Promise<Editor> {
  const [input, output] = [new PassThrough(), new PassThrough()];
  const served = server.serve({ input, output, ...more });
  const updates: SessionUpdate[] = [];
  const asked: RequestPermissionRequest[] = [];
  const waits = new Map<string, PromiseWithResolvers<unknown>>();
  const connection = client({ name: 'editor' })
    .onRequest(methods.client.session.requestPermission, async ({ params }) => {
      asked.push(params);
      return permit(params);
    })
    .onNotification(methods.client.session.update, ({ params }) => {
      updates.push(params.update);
      waits.get(params.update.sessionUpdate)?.resolve(params.update);
    })
    .connect(ndJsonStream(Writable.toWeb(input), Readable.toWeb(output)));
  const { agent } = connection;
  async function quit(): Promise<void> {
    input.end();
    await served;
    connection.close();
  }
  onTestFinished(quit);
  await agent.request(methods.agent.initialize, {
    protocolVersion: PROTOCOL_VERSION,
    clientCapabilities: {},
  });
  return {
    agent,
    updates,
    asked,
    quit,
    next: async (kind): Promise<unknown> => {
      const wait = Promise.withResolvers<unknown>();
      waits.set(kind, wait);
      return wait.promise;
    },
    open: async (cwd = '/work'): Promise<string> => {
      const { sessionId } = await agent.request(methods.agent.session.new, { cwd, mcpServers: [] });
      return sessionId;
    },
    say: async (sessionId, text): Promise<PromptResponse> =>
      agent.request(methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text }] }),
    said: (): string =>
      updates
        .flatMap((item) =>
          item.sessionUpdate === 'agent_message_chunk' && item.content.type === 'text'
            ? [item.content.text]
            : [],
        )
        .join(''),
  };
}
