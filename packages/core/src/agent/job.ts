import type { Compact, Press } from '#src/agent/compact';
import type { Gist } from '#src/agent/gist';
import type { Reached, Referee, Tried } from '#src/agent/goal';
import type { Bound } from '#src/agent/hooks';
import type { CallBlock, FileBlock, Message, ResultBlock, SourceBlock } from '#src/agent/message';
import type {
  Choice,
  HostedSpec,
  Model,
  Reason,
  Settings,
  ToolSpec,
  Usage,
} from '#src/agent/model';
import type { Finder } from '#src/agent/search';
import type { Made } from '#src/agent/setup';
import type { Skills } from '#src/agent/skill';
import type { Fence } from '#src/guard/guard';
import type { Turn } from '#src/memory/memory';
import type { Scope } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';

/** What an agent returns. */
export type Reply<TData> = {
  /** The answer: the structured output if the agent has an `output` schema, or the text. */
  readonly data: TData;
  readonly text: string;
  /** The messages this run added. */
  readonly messages: readonly Message[];
  /** The pages and documents that the model used, each once. They are in `messages` too. */
  readonly sources: readonly SourceBlock[];
  /** The files that the model made. They are in `messages` too. */
  readonly files: readonly FileBlock[];
  readonly usage: Usage;
  /** How many times the model was asked. */
  readonly steps: number;
  readonly reason: Reason;
  /** Whether the goal was reached, if the agent has one. If not, `data` is the last try. */
  readonly goal?: Reached;
};

/** What a step may change before the model is asked. */
export type Plan = {
  readonly messages?: readonly Message[];
  readonly model?: Model;
  /** The keys of the tools to offer, also of those in `hosted`. */
  readonly tools?: readonly string[];
  readonly choice?: Choice;
  readonly settings?: Settings;
};

export type Job = {
  readonly id: string;
  readonly models: readonly Model[];
  /** The instructions, and what the agent remembers. */
  readonly system: readonly string[];
  /** The conversation before this run. */
  readonly history: readonly Message[];
  /** Keeps the conversation once there is an answer. */
  readonly keep: ((turn: Turn) => Promise<void>) | undefined;
  readonly messages: readonly Message[];
  readonly tools: Readonly<Record<string, Unit>>;
  readonly skills: Skills<Bag>;
  readonly search: Finder | undefined;
  /** What the steps of the agent's own functions returned, unless there are none. */
  readonly made: Made | undefined;
  /** Whether the set of tools can change while the run waits. */
  readonly varied: boolean;
  readonly specs: readonly ToolSpec[];
  /** The tools that the provider of the model runs. */
  readonly hosted: readonly HostedSpec[];
  readonly output: Schema | undefined;
  readonly goal: Referee | undefined;
  /** How to keep the conversation small, and what does it once the run has begun. */
  readonly compact: Compact | undefined;
  readonly press?: Press;
  readonly settings: Settings;
  readonly limit: { readonly steps: number; readonly tokens: number; readonly cost: number };
  readonly plan: ((at: Progress) => Promise<Plan> | Plan) | undefined;
  readonly deps: Bag;
  readonly guards: Fence;
  readonly hooks: Bound | undefined;
  readonly scope: Scope;
};

/** How far a run is. */
export type Progress = {
  /** The number of finished steps. */
  readonly steps: number;
  readonly messages: readonly Message[];
  readonly usage: Usage;
};

/** A call that runs while the agent goes on. */
export type Task = {
  readonly call: CallBlock;
  /** Its progress. */
  readonly state?: unknown;
  /** An answer that it has not used yet. */
  readonly answer?: { readonly value: unknown } | undefined;
  /** What it returned, until the agent has read it. */
  readonly result?: ResultBlock;
};

export type State = {
  /** When the run began. */
  readonly time: number;
  /** What the agent was given, once its guards have checked it. */
  readonly input?: readonly Message[];
  /** Why the model stopped last. */
  readonly reason: Reason;
  /** Progress of the tool calls of the current step. */
  readonly calls?: unknown;
  /** The calls that run while the agent goes on. `next` is the one that the next answer is for. */
  readonly tasks?: {
    readonly list: Readonly<Record<string, Task>>;
    readonly next?: string | undefined;
    readonly answer?: { readonly value: unknown } | undefined;
  };
  /** What the steps of the agent's own functions returned, by the name of the function. */
  readonly made?: Made | undefined;
  /** How often each guard has asked for another answer, by its id. */
  readonly refused?: Readonly<Record<string, number>>;
  /** What the judge of the goal has said. */
  readonly goal?: Tried;
  /** How many tokens the messages may have, once a model has said that they are too long. */
  readonly cap?: number;
  /** The summary of the first messages of the run, for the model only. */
  readonly gist?: Gist;
  /** What was used before a limit was reached. Continuing the run gives it a new allowance. */
  readonly spent?: { readonly steps: number; readonly tokens: number; readonly cost?: number };
} & Progress;
