import { expect, vi } from 'vitest';
import type { Heard, Message } from '#src/index';
import type { Process } from '#test/talk/talk';

function textof({ content }: Message): string {
  return JSON.stringify(content);
}

// What a page would show: whole messages and the pieces of new ones, one line each.
export function lines(all: readonly Heard[]): readonly string[] {
  const now = { message: '' };
  const res: string[] = [];
  for (const item of all) {
    if (item.type === 'message') {
      const { role } = item.message;
      const said = /"text":"(?<text>[^"]*)"/u.exec(textof(item.message))?.groups?.text;
      res.push(`${role}: ${said ?? textof(item.message).slice(0, 30)}`);
    } else if (item.type === 'text' && item.message === now.message) {
      res.push(`${res.pop()}${item.text}`);
    } else if (item.type === 'text') {
      now.message = item.message;
      res.push(`assistant: ${item.text}`);
    } else if (item.type === 'paused' || item.type === 'ended') {
      res.push(item.type);
    }
  }
  return res;
}

export type Page = {
  readonly all: Heard[];
  readonly close: () => void;
  readonly done: Promise<void>;
};

export function open(app: Process, last?: number): Page {
  const all: Heard[] = [];
  const stop = new AbortController();
  const more = { signal: stop.signal, ...(last !== undefined && { last }) };
  async function read(): Promise<void> {
    for await (const item of app.listen('chat', { thread: 't', user: 'ada' }, more)) {
      all.push(item);
    }
  }
  return {
    all,
    done: read(),
    close: (): void => {
      stop.abort();
    },
  };
}

export async function shows(page: Page, expected: readonly string[]): Promise<void> {
  await vi.waitFor(
    () => {
      expect(lines(page.all)).toStrictEqual(expected);
    },
    { timeout: 4000 },
  );
}

// What a page shows of one run without tools.
export const talk: readonly string[] = ['user: "Hi"', 'assistant: Hello there', 'ended'];
