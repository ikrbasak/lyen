import { TaskState } from '@a2a-js/sdk';
import type { AgentCard, TaskStatusUpdateEvent } from '@a2a-js/sdk';
import {
  AgentEvent,
  DefaultRequestHandler,
  InMemoryTaskStore,
  JsonRpcTransportHandler,
  ServerCallContext,
} from '@a2a-js/sdk/server';
import type { ExecutionEventBus, RequestContext } from '@a2a-js/sdk/server';
import { listen } from '#test/host';
import type { Host } from '#test/host';
import { say, text, words } from '#test/peer';

/** What an agent of the official SDK does with one message. */
export type Turn = (said: string, out: Out) => Promise<void>;

/** What a turn can send. */
export type Out = {
  readonly write: (words: string, append?: boolean) => void;
  readonly state: (state: TaskState, words?: string) => void;
  /** Resolves when the task was canceled. */
  readonly canceled: Promise<unknown>;
};

export type Agent = Host & {
  /** The methods that were called, in order. */
  readonly calls: readonly string[];
  /** The tasks that were begun. */
  readonly tasks: readonly string[];
};

function cardof(url: string, streaming: boolean): AgentCard {
  return {
    name: 'Official',
    description: 'An agent of the official SDK',
    version: '2',
    supportedInterfaces: [
      { url: `${url}/old`, protocolBinding: 'JSONRPC', protocolVersion: '0.3', tenant: '' },
      { url: `${url}/rpc`, protocolBinding: 'JSONRPC', protocolVersion: '1.0', tenant: '' },
    ],
    provider: undefined,
    capabilities: { streaming, pushNotifications: false, extensions: [] },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ['text/plain'],
    defaultOutputModes: ['text/plain'],
    skills: [],
    signatures: [],
  };
}

function update({
  taskId,
  contextId,
}: RequestContext): Pick<TaskStatusUpdateEvent, 'taskId' | 'contextId' | 'metadata'> {
  return { taskId, contextId, metadata: undefined };
}

function outof(context: RequestContext, bus: ExecutionEventBus, canceled: Promise<unknown>): Out {
  const { taskId, contextId } = context;
  return {
    canceled,
    write: (value, append = false): void => {
      const artifact = {
        artifactId: 'a',
        name: '',
        description: '',
        parts: [text(value)],
        metadata: undefined,
        extensions: [],
      };
      const more = { artifact, append, lastChunk: false };
      bus.publish(AgentEvent.artifactUpdate({ ...update(context), ...more }));
    },
    state: (state, value): void => {
      const message = value === undefined ? undefined : say(value, { taskId, contextId });
      const status = { state, message, timestamp: new Date().toISOString() };
      bus.publish(AgentEvent.statusUpdate({ ...update(context), status }));
    },
  };
}

function encode(body: unknown): string {
  return `data: ${JSON.stringify(body)}\n\n`;
}

// An agent made with the official SDK, which knows nothing of ours.
export async function official(turn: Turn, streaming = true): Promise<Agent> {
  const [calls, tasks]: [string[], string[]] = [[], []];
  const ends = new Map<string, () => void>();
  const host = await listen(async () => new Response('Not ready', { status: 503 }));
  const card = cardof(host.url, streaming);
  const handler = new DefaultRequestHandler(card, new InMemoryTaskStore(), {
    execute: async (context, bus): Promise<void> => {
      const { taskId: id, contextId, request, task } = context;
      const { promise, resolve } = Promise.withResolvers<unknown>();
      ends.set(id, () => {
        resolve(true);
      });
      const status = {
        state: TaskState.TASK_STATE_WORKING,
        message: undefined,
        timestamp: undefined,
      };
      const fresh = { id, contextId, status, artifacts: [], history: [], metadata: undefined };
      if (!task) {
        tasks.push(id);
      }
      bus.publish(AgentEvent.task(task ? { ...task, status } : fresh));
      await turn(words(request.message?.parts), outof(context, bus, promise));
      bus.finished();
    },
    cancelTask: async (taskId, bus): Promise<void> => {
      const status = {
        state: TaskState.TASK_STATE_CANCELED,
        message: undefined,
        timestamp: undefined,
      };
      bus.publish(AgentEvent.statusUpdate({ taskId, contextId: '', status, metadata: undefined }));
      ends.get(taskId)?.();
    },
  });
  const rpc = new JsonRpcTransportHandler(handler);
  host.answer = async (request): Promise<Response> => {
    if (request.method === 'GET') {
      return Response.json(card);
    }
    const body = await request.text();
    calls.push(/"method":"(?<name>\w+)"/u.exec(body)?.groups?.name ?? '');
    const requestedVersion = request.headers.get('a2a-version') ?? '';
    const answer = await rpc.handle(body, new ServerCallContext({ requestedVersion }));
    if (!(Symbol.asyncIterator in answer)) {
      return Response.json(answer);
    }
    const events = ReadableStream.from(answer).pipeThrough(
      new TransformStream<unknown, string>({
        transform: (event, out): void => {
          out.enqueue(encode(event));
        },
      }),
    );
    return new Response(events.pipeThrough(new TextEncoderStream()), {
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  return Object.assign(host, { calls, tasks });
}
