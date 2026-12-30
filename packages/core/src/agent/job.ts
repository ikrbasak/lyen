import type { Message } from '#src/agent/message';
import type { Choice, Model, Reason, Settings, ToolSpec, Usage } from '#src/agent/model';
import type { Skills } from '#src/agent/skill';
import type { Fence } from '#src/guard/guard';
import type { Turn } from '#src/memory/memory';
import type { Scope } from '#src/run/scope';
import type { Bag, Unit } from '#src/tool/exec';
import type { Schema } from '#src/tool/schema';

/** What an agent returns. */
export interface Reply<TData> {
  /** The answer: the structured output if the agent has an `output` schema, or the text. */
  readonly data: TData;
  readonly text: string;
  /** The messages this run added. */
  readonly messages: readonly Message[];
  readonly usage: Usage;
  /** How many times the model was asked. */
  readonly steps: number;
  readonly reason: Reason;
}

/** What a step may change before the model is asked. */
export interface Plan {
  readonly messages?: readonly Message[];
  readonly model?: Model;
  /** The keys of the tools to offer. */
  readonly tools?: readonly string[];
  readonly choice?: Choice;
  readonly settings?: Settings;
}

export interface Job {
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
  readonly specs: readonly ToolSpec[];
  readonly output: Schema | undefined;
  readonly settings: Settings;
  readonly limit: { readonly steps: number; readonly tokens: number };
  readonly plan: ((at: Progress) => Promise<Plan> | Plan) | undefined;
  readonly deps: Bag;
  readonly guards: Fence;
  readonly scope: Scope;
}

/** How far a run is. */
export interface Progress {
  /** The number of finished steps. */
  readonly steps: number;
  readonly messages: readonly Message[];
  readonly usage: Usage;
}

export interface State extends Progress {
  /** When the run began. */
  readonly time: number;
  /** What the agent was given, once its guards have checked it. */
  readonly input?: readonly Message[];
  /** Why the model stopped last. */
  readonly reason: Reason;
  /** Progress of the tool calls of the current step. */
  readonly calls?: unknown;
  /** What was used before a limit was reached. Continuing the run gives it a new allowance. */
  readonly spent?: { readonly steps: number; readonly tokens: number };
}
