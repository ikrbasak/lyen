import { RefusedError, isjson, need, parse, words } from '#src/json';
import type { Json } from '#src/json';
import { checkaudio, checkitem, checkresponse, checksession } from '#src/realtime/check';
import type { Intent } from '#src/realtime/check';
import { append, commit } from '#src/realtime/hear';
import { respond } from '#src/realtime/speak';
import { add, find } from '#src/realtime/state';
import type { Item, State } from '#src/realtime/state';

/** A live session, as the server sees it. */
export type Session = {
  /** What the model knows of the conversation. */
  readonly items: readonly Readonly<Item>[];
  /** What the client sent, in order. */
  readonly sent: readonly Json[];
  /** What the client did wrong. */
  readonly refused: readonly string[];
  /** Takes one message of the client. */
  readonly take: (text: string) => void;
  /** Resolves when the client has sent so many of one type. */
  readonly until: (type: string, count?: number) => Promise<void>;
};

const kinds = ['system', 'user', 'assistant', 'function_call', 'function_call_output'] as const;

function saidin({ content, output }: Json): string {
  const first: unknown = Array.isArray(content) ? content[0] : undefined;
  return isjson(first) ? JSON.stringify(first.text ?? '') : JSON.stringify(output);
}

function create(state: State, { item, previous_item_id: before }: Json): void {
  const from = checkitem(item);
  const { items, id } = state;
  const after =
    typeof before === 'string' && before !== 'root' ? find(state, before, 'create') : -1;
  const place = before === undefined ? items.length : after + 1;
  const name = from.type === 'message' ? from.role : from.type;
  const kind = kinds.find((one) => one === name);
  need(kind !== undefined, 'Invalid item.');
  const call = kind.startsWith('function_call') ? words(from.call_id, 'item.call_id') : undefined;
  need(
    kind !== 'function_call_output' ||
      items.slice(0, place).some((old) => old.kind === 'function_call' && old.text === call),
    `Tool call ID '${call}' not found in conversation.`,
    { code: 'invalid_tool_call_id' },
  );
  const text = kind === 'function_call' && call !== undefined ? call : String(parse(saidin(from)));
  const own = from.id === undefined ? id('item') : words(from.id, 'item.id');
  add(state, { id: own, kind, text, ms: undefined }, place);
}

function truncate(state: State, event: Json): void {
  const item = state.items[find(state, event.item_id, 'truncate')];
  const { audio_end_ms: end, content_index: part } = event;
  need(part === 0 && Number.isInteger(end), "Invalid 'audio_end_ms'.", { at: 'audio_end_ms' });
  need(
    item?.kind === 'assistant' && item.ms !== undefined && Number(end) <= item.ms,
    `Audio content of ${item?.ms}ms is already shorter than ${Number(end)}ms`,
    { code: 'invalid_value' },
  );
  Object.assign(item, { ms: Number(end), text: '' });
  state.send({ type: 'conversation.item.truncated', item_id: item.id, audio_end_ms: end });
}

function answer(state: State, event: Json): void {
  checkresponse(event.response);
  need(!state.running, 'Conversation already has an active response in progress.', {
    code: 'conversation_already_has_active_response',
  });
  const next = state.answers.shift();
  need(next !== undefined, 'The script has no more answers');
  const run = { id: state.id('resp'), cancelled: false, stop: Promise.withResolvers<boolean>() };
  state.running = run;
  void respond({ state, run, answer: next });
}

function update(state: State, intent: Intent, event: Json): void {
  const next = checksession(event.session, intent);
  const { input = {}, output = {} } = isjson(next.audio) ? next.audio : {};
  need(!state.spoke || !isjson(output) || output.voice === undefined, 'Cannot update the voice.', {
    code: 'cannot_update_voice',
  });
  state.manual = isjson(input) && input.turn_detection === null;
  state.send({ type: 'session.updated', session: next });
}

function cancel({ running }: State): void {
  need(running !== undefined, 'Cancellation failed: no active response found', {
    code: 'response_cancel_not_active',
  });
  running.cancelled = true;
  running.stop.resolve(true);
}

type Handle = (state: State, event: Json, intent: Intent) => void;

const handlers: Readonly<Record<string, Handle>> = {
  'session.update': (state, event, intent) => {
    update(state, intent, event);
  },
  'input_audio_buffer.append': (state, { audio }) => {
    append(state, checkaudio(audio));
  },
  'input_audio_buffer.commit': (state) => {
    commit(state);
  },
  'conversation.item.create': create,
  'conversation.item.delete': (state, { item_id: id }) => {
    state.items.splice(find(state, id, 'delete'), 1);
    state.send({ type: 'conversation.item.deleted', item_id: id });
  },
  'conversation.item.truncate': truncate,
  'response.create': answer,
  'response.cancel': cancel,
};

/**
 * Plays the server of one session.
 *
 * @param intent - Which kind of session the client asked for.
 * @param state - What is heard and said.
 * @returns The session.
 */
export function session(intent: Intent, state: State): Session {
  const sent: Json[] = [];
  const refused: string[] = [];
  let bell = Promise.withResolvers<boolean>();

  function handle(event: Json): void {
    const run = typeof event.type === 'string' ? handlers[event.type] : undefined;
    need(run !== undefined, `Invalid value for 'type'.`, { at: 'type' });
    run(state, event, intent);
  }

  const res: Session = {
    items: state.items,
    sent,
    refused,
    take: (text) => {
      const body = parse(text);
      const event = isjson(body) ? body : {};
      try {
        handle(event);
      } catch (error) {
        const why = error instanceof RefusedError ? error : new RefusedError(String(error));
        const { message, code = null, at: param = null } = why;
        refused.push(message);
        const about = { type: 'invalid_request_error', code, message, param };
        state.send({ type: 'error', error: { ...about, event_id: event.event_id ?? null } });
      }
      sent.push(event);
      bell.resolve(true);
      bell = Promise.withResolvers<boolean>();
    },
    until: async (type, count = 1) => {
      while (sent.filter((event) => event.type === type).length < count) {
        await bell.promise;
      }
    },
  };
  state.send({ type: 'session.created', session: { type: intent, id: state.id('sess') } });
  return res;
}
