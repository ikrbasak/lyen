import { isdata, parse, part, text } from '#src/data';
import type { Data } from '#src/data';
import type { Site } from '#test/app';

const url = 'http://127.0.0.1/a2a';

export function dataof(value: unknown): Data {
  return isdata(value) ? value : {};
}

// A request exactly as it is on the wire.
export function wire(body: string, headers: Readonly<Record<string, string>> = {}): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'a2a-version': '1.0', ...headers },
    body,
  });
}

export function envelope(method: string, params: Data): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
}

// Calls a method, and returns the whole answer.
export async function call(
  { server }: Site,
  method: string,
  params: Data,
  caller = 'ada',
): Promise<Data> {
  const response = await server.fetch(wire(envelope(method, params)), { caller });
  return dataof(await response.json());
}

// Calls a method, and returns only its code if it fails.
export async function code(...args: Parameters<typeof call>): Promise<unknown> {
  const body = await call(...args);
  return part(body, 'error')?.code ?? body;
}

// A first message. Its id is its text, if there is no other.
export function first(words: string, more: Data = {}): Data {
  return { message: { messageId: words, role: 'ROLE_USER', parts: [{ text: words }], ...more } };
}

// What a caller needs of a task: its id, context and state, and its text.
export function seen(body: Data): {
  readonly id: string;
  readonly context: string;
  readonly state: string;
  readonly made: unknown;
} {
  const result = part(body, 'result');
  const task = part(result, 'task') ?? result;
  return {
    id: text(task, 'id') ?? '',
    context: text(task, 'contextId') ?? '',
    state: text(part(task, 'status'), 'state') ?? '',
    made: task?.artifacts,
  };
}

// Reads a stream event by event.
export async function* follow(response: Response): AsyncGenerator<Data, void> {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of response.body ?? []) {
    rest += decoder.decode(new Uint8Array(chunk), { stream: true });
    const parts = rest.split('\n\n');
    rest = parts.pop() ?? '';
    for (const event of parts.filter((item) => item.startsWith('data: '))) {
      yield part(parse(event.slice('data: '.length)), 'result') ?? {};
    }
  }
}
