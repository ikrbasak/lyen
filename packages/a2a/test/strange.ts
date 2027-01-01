import { parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import { client } from '#test/desk';
import { listen } from '#test/host';
import type { Host } from '#test/host';

export const prompt = 'To Rome';
export const task: Data = { id: 't', contextId: 'c' };
export const words: readonly Data[] = [{ artifactId: 'a', parts: [{ text: 'By train' }] }];
export const working: Data = { ...task, status: { state: 'TASK_STATE_WORKING' } };
export const done: Data = { ...task, status: { state: 'TASK_STATE_COMPLETED' }, artifacts: words };

export type Asked = { readonly method: string; readonly params: Data; readonly headers: Headers };
export type Answers = Readonly<
  Record<string, (asked: Asked) => Response | undefined | Promise<Response | undefined>>
>;
export type Peer = Host & { readonly calls: Asked[]; card: Data };

export function result(value: unknown): Response {
  return Response.json({ jsonrpc: '2.0', id: 1, result: value });
}

export function refuse(code: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', id: 1, error: { code, message } });
}

export function event(value: unknown): string {
  return `data: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: value })}\n\n`;
}

export function events(...body: readonly string[]): Response {
  return new Response(body.join(''), { headers: { 'content-type': 'text/event-stream; x=y' } });
}

// Sends these, and then nothing for ever.
export function silent(...body: readonly (string | Promise<string>)[]): Response {
  const stream = new ReadableStream<Uint8Array>({
    start: async (out): Promise<void> => {
      for (const item of body) {
        out.enqueue(new TextEncoder().encode(await item));
      }
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}

// An agent that answers each method as a test wants.
export async function peer(answers: Answers, streaming = true): Promise<Peer> {
  const calls: Asked[] = [];
  const host = await listen(async () => new Response());
  const res: Peer = Object.assign(host, {
    calls,
    card: {
      name: 'Strange',
      supportedInterfaces: [
        { url: `${host.url}/rpc`, protocolBinding: 'JSONRPC', protocolVersion: '1.0', tenant: 'x' },
      ],
      capabilities: { streaming },
    },
  });
  res.answer = async (request): Promise<Response> => {
    const { headers } = request;
    if (request.method === 'GET') {
      calls.push({ method: 'card', params: {}, headers });
      return Response.json(res.card);
    }
    const body = parse(await request.text());
    const asked = {
      method: text(body, 'method') ?? '',
      params: part(body, 'params') ?? {},
      headers,
    };
    calls.push(asked);
    return (await answers[asked.method]?.(asked)) ?? refuse(-32_601, 'Method not found');
  };
  return res;
}

export function names({ calls }: Peer): readonly string[] {
  return calls.map(({ method }) => method);
}

// What goes wrong with a request.
export async function fails(
  url: string,
  more: Parameters<typeof client>[1] = {},
): Promise<unknown> {
  try {
    return await client(url, more).send(prompt);
  } catch (error) {
    return error;
  }
}
