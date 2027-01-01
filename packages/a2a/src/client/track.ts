import { broken } from '#src/client/error';
import type { Update } from '#src/client/options';
import { textof } from '#src/client/result';
import { list, part, text } from '#src/data';
import type { Data } from '#src/data';
import { contentof, isover, stateof } from '#src/wire';
import type { Content, State } from '#src/wire';

/** How a task is doing, as far as the agent has said. It is saved with the run. */
export type Snap = {
  readonly state: State;
  /** Nothing if the agent answered without a task. */
  readonly task?: string;
  readonly context?: string;
  /** What it made. */
  readonly content: readonly Content[];
  /** What it says about its state. */
  readonly said: readonly Content[];
  /** Tells this state from an earlier one of the same kind, if the agent gives a time or an id. */
  readonly mark?: string;
};

/** Puts together what an agent sends about one task. */
export type Track = {
  readonly add: (event: Data) => void;
  /** What is known so far. */
  readonly snap: () => Snap | undefined;
  /** Whether nothing was missed, because the task itself came first. */
  readonly whole: () => boolean;
};

export function rests({ state }: Snap): boolean {
  return isover(state) || state === 'input' || state === 'auth';
}

// Puts texts that follow each other together. Agents that stream keep each piece as a part of its
// own, and what was streamed and what is read later must be the same.
function joined(content: readonly Content[]): readonly Content[] {
  const res: Content[] = [];
  const now = { text: '' };
  for (const block of content) {
    if (block.type === 'text') {
      if (res.at(-1)?.type === 'text') {
        res.pop();
      } else {
        now.text = '';
      }
      now.text += block.text;
      res.push({ type: 'text', text: now.text });
    } else {
      res.push(block);
    }
  }
  return res;
}

type Mine = Pick<Snap, 'state' | 'task' | 'context' | 'said' | 'mark'>;

/** What the parts of one track share. */
type Desk = {
  readonly agent: string;
  readonly emit: (update: Update) => void;
  /** What the agent made, by the id of the artifact. */
  readonly made: Map<string, readonly Content[]>;
  mine?: Mine;
  whole: boolean;
};

function partsof({ agent }: Desk, value: unknown): readonly Content[] {
  return list(value, 'parts').map((item) => {
    const content = contentof(item);
    if (!content) {
      throw broken(agent, 'A part of a message is not valid');
    }
    return content;
  });
}

function place({ agent, mine }: Desk, value: Data, key: string): Pick<Mine, 'task' | 'context'> {
  const task = text(value, key) ?? mine?.task;
  const context = text(value, 'contextId') ?? mine?.context;
  if (task === undefined || (mine?.task ?? task) !== task) {
    throw broken(agent, 'An answer is about another task');
  }
  return { task, ...(context !== undefined && { context }) };
}

function status(desk: Desk, value: Data, key = 'taskId'): void {
  const { agent, emit, mine } = desk;
  const raw = part(value, 'status');
  const state = stateof(raw?.state);
  if (!state) {
    throw broken(agent, 'A task has no valid state');
  }
  const message = part(raw, 'message');
  const said = partsof(desk, message);
  const stamp = [text(raw, 'timestamp'), text(message, 'messageId')];
  const words = textof(said);
  if (state !== mine?.state || words !== '') {
    emit({ type: 'a2a', agent, state, ...(words !== '' && { text: words }) });
  }
  const known = stamp.some((item) => item !== undefined);
  const mark = known && { mark: [state, ...stamp].join('|') };
  desk.mine = { ...place(desk, value, key), state, said, ...mark };
}

function artifact(desk: Desk, value: Data): void {
  const { agent, emit, made } = desk;
  const raw = part(value, 'artifact');
  const id = text(raw, 'artifactId');
  if (id === undefined) {
    throw broken(agent, 'An artifact has no id');
  }
  const content = partsof(desk, raw);
  const append = value.append === true;
  desk.mine = { state: 'working', said: [], ...desk.mine, ...place(desk, value, 'taskId') };
  made.set(id, joined([...(append ? (made.get(id) ?? []) : []), ...content]));
  const words = textof(content);
  if (words !== '') {
    emit({ type: 'a2a', agent, text: words, append });
  }
}

function whole(desk: Desk, value: Data): void {
  const { made } = desk;
  status(desk, value, 'id');
  desk.whole = true;
  made.clear();
  for (const item of list(value, 'artifacts')) {
    made.set(text(item, 'artifactId') ?? String(made.size), joined(partsof(desk, item)));
  }
}

function answered(desk: Desk, value: Data): void {
  const context = text(value, 'contextId');
  desk.whole = true;
  desk.mine = {
    state: 'completed',
    said: partsof(desk, value),
    ...(context !== undefined && { context }),
  };
}

const kinds: readonly (readonly [string, (desk: Desk, value: Data) => void])[] = [
  ['task', whole],
  ['message', answered],
  ['statusUpdate', status],
  ['artifactUpdate', artifact],
];

export function track(agent: string, emit: (update: Update) => void): Track {
  const desk: Desk = { agent, emit, made: new Map(), whole: false };
  return {
    add: (event): void => {
      for (const [kind, take] of kinds) {
        const value = part(event, kind);
        if (value) {
          take(desk, value);
          return;
        }
      }
      throw broken(agent, 'An answer has neither a task nor a message');
    },
    snap: (): Snap | undefined =>
      desk.mine && { ...desk.mine, content: [...desk.made.values()].flat() },
    whole: (): boolean => desk.whole,
  };
}
