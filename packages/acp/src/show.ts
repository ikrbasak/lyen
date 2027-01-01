import type { Event } from '@lyen/core';
import { fileblock, textblock } from '#src/content';
import type { Old } from '#src/content';
import type { Data } from '#src/data';
import type { Diff, Look, Settings, ToolCall } from '#src/options';

const cfg = { words: 20_000 } as const;

/** Shows an editor what happens in a run. */
export type Screen = {
  readonly add: (event: Event) => void;
  readonly say: (words: string) => void;
  /** Whether the agent has written something. */
  readonly spoke: () => boolean;
  /** The call that a question is about, as the editor knows it. */
  readonly known: (input: unknown) => Data | undefined;
  /** Marks calls that never ended. */
  readonly close: () => void;
};

function short(words: string): string {
  return words.length > cfg.words ? `${words.slice(0, cfg.words)}\n[...]` : words;
}

function wordsof(data: unknown): string {
  return typeof data === 'string' ? data : (JSON.stringify(data) ?? '');
}

function piece(item: string | Diff): Data {
  if (typeof item === 'string') {
    return { type: 'content', content: textblock(short(item)) };
  }
  const { path, before, after } = item;
  return { type: 'diff', path, newText: after, ...(before !== undefined && { oldText: before }) };
}

// The parts of a look that were chosen.
function chosen({ title, kind, files, content }: Look): Data {
  return {
    ...(title !== undefined && { title }),
    ...(kind !== undefined && { kind }),
    ...(files && { locations: files }),
    ...(content && { content: content.map((item) => piece(item)) }),
  };
}

type Update = (update: Data) => void;
type Sight = { readonly look: Settings['look']; readonly update: Update };

function begin({ look, update }: Sight, toolCallId: string, call: ToolCall): void {
  const { tool, input } = call;
  const usual = { title: tool, kind: 'other', name: tool };
  const base = { sessionUpdate: 'tool_call', toolCallId, status: 'in_progress', rawInput: input };
  update({ ...base, ...usual, ...chosen(look?.(call) ?? {}) });
}

function end({ look, update }: Sight, toolCallId: string, call: ToolCall): void {
  const base = { sessionUpdate: 'tool_call_update', toolCallId, status: 'completed' };
  const content = [piece(wordsof(call.data))];
  update({ ...base, content, ...chosen(look?.(call) ?? {}) });
}

function fail({ update }: Sight, toolCallId: string, error?: string): void {
  const base = { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed' };
  update({ ...base, ...(error !== undefined && { content: [piece(error)] }) });
}

const chunks = {
  user: 'user_message_chunk',
  agent: 'agent_message_chunk',
  thought: 'agent_thought_chunk',
};

// Shows an old conversation again.
export function replay(sight: Sight, old: readonly Old[]): void {
  const inputs = new Map<string, unknown>();
  for (const item of old) {
    if (item.type === 'call') {
      inputs.set(item.id, item.input);
      begin(sight, item.id, item);
    } else if (item.type === 'result') {
      const { id, tool, data, failed } = item;
      if (failed) {
        fail(sight, id, wordsof(data));
      } else {
        end(sight, id, { tool, input: inputs.get(id), data });
      }
    } else {
      sight.update({ sessionUpdate: chunks[item.type], content: item.content });
    }
  }
}

export function screen(sight: Sight, run: string): Screen {
  const { update } = sight;
  // A call that waited starts again when its run goes on, and is still the same call.
  const open = new Map<string, ToolCall>();
  const now = { spoke: false };
  function call(event: Event, id: string): void {
    const tool = event.path.at(-1) ?? '';
    if (event.type === 'start' && !open.has(id)) {
      open.set(id, { tool, input: event.input });
      begin(sight, id, { tool, input: event.input });
    }
    if (event.type === 'end') {
      end(sight, id, { tool, input: open.get(id)?.input, data: event.data });
      open.delete(id);
    }
    if (event.type === 'fail') {
      fail(sight, id, event.error);
      open.delete(id);
    }
  }
  function write(sessionUpdate: string, content: Data, messageId?: string): void {
    update({ sessionUpdate, content, ...(messageId !== undefined && { messageId }) });
  }
  return {
    add: (event): void => {
      if ('call' in event) {
        // The agent itself is no tool of its own.
        if (event.path.length > 1) {
          call(event, [run, ...event.path.slice(1), event.call].join('/'));
        }
        return;
      }
      if (event.path.length > 1) {
        return;
      }
      if (event.type === 'text') {
        now.spoke = true;
        write(chunks.agent, textblock(event.text), event.message);
      }
      if (event.type === 'reasoning') {
        write(chunks.thought, textblock(event.text), event.message);
      }
      if (event.type === 'file') {
        write(chunks.agent, fileblock(event.file), event.message);
      }
    },
    say: (words): void => {
      write(chunks.agent, textblock(words));
    },
    spoke: (): boolean => now.spoke,
    known: (input): Data | undefined => {
      const text = JSON.stringify(input);
      const found = [...open].findLast(([, item]) => JSON.stringify(item.input) === text);
      return found && { toolCallId: found[0], ...chosen(sight.look?.(found[1]) ?? {}) };
    },
    close: (): void => {
      for (const id of open.keys()) {
        fail(sight, id);
      }
      open.clear();
    },
  };
}
