import type { Compact } from '#src/agent/compact';
import type { Extra } from '#src/agent/extra';
import type { Goal } from '#src/agent/goal';
import type { Hooks } from '#src/agent/hooks';
import type { Plan, Progress, Reply } from '#src/agent/job';
import type { HostedTool, Model, Settings } from '#src/agent/model';
import type { prompt } from '#src/agent/prompt';
import type { SearchOptions } from '#src/agent/search';
import type { BeginSetup, Dynamic, Setup } from '#src/agent/setup';
import type { Skills } from '#src/agent/skill';
import type { Guards } from '#src/guard/guard';
import type { Memory } from '#src/memory/memory';
import type { Out, Schema } from '#src/tool/schema';
import type { Options, Tool, Traits } from '#src/tool/tool';
import type { Tools } from '#src/tool/tools';

/** An agent: a tool that takes a prompt and returns a {@link Reply}. */
export type Agent<TDeps, TKey extends keyof TDeps, TData> = Tool<
  TDeps,
  TKey,
  typeof prompt,
  Reply<TData>
> & {
  readonly traits?: Traits;
};

/** What the `agent` function of a kit takes. */
export type AgentOptions<
  TDeps,
  TTools extends Tools<TDeps>,
  TKey extends keyof TDeps,
  TOutput extends Schema,
  TSkills extends Skills<TDeps> = Record<never, never>,
  TGuards extends Guards<TDeps> = readonly never[],
> = {
  /** The model. With a list, the next one is used when one fails before it answers. */
  readonly model: Dynamic<Pick<TDeps, TKey>, Model | readonly Model[]>;
  /** What the agent is and how it should behave. */
  readonly instructions:
    | string
    | ((ctx: BeginSetup<Pick<TDeps, TKey>>) => string | Promise<string>);
  /** What the model can call: tools, workflows and other agents. */
  readonly tools?: TTools;
  /**
   * Tools that the provider of the model runs, such as a web search, by the name the model sees.
   * They need no approval and cannot be stopped, and a model of another provider does not see them.
   */
  readonly hosted?: Readonly<Record<string, HostedTool>>;
  /**
   * For agents with very many tools: instead of all of them, the model sees those in `always` and a
   * tool named `toolbox` that finds the others by what they do. What it found stays visible for the
   * rest of the conversation. `plan.tools` can only narrow what is visible, so list `toolbox` there
   * to keep the search.
   */
  readonly search?: true | SearchOptions<keyof NoInfer<TTools> & string>;
  /** Know-how with its own tools, which the model loads when it needs it. */
  readonly skills?: TSkills;
  /** Adds tools and skills for one run. The agent's own `needs` must hold what they need. */
  readonly extra?: Extra<Pick<TDeps, NoInfer<TKey>>>;
  /**
   * Rules for what people send, what the agent writes and what its tools return, in order. Those that
   * only refuse run at the same time. With a guard on the output, text is streamed step by step
   * instead of word by word, unless all of them are `live`. With `hosted` tools and a guard on
   * results it always is. The results have already been read
   * by the model, so one that is blocked fails the run.
   */
  readonly guards?: TGuards;
  /** Code that runs before and after each tool call. It can change the input or the result, or block the call. */
  readonly hooks?: Hooks<Pick<TDeps, NoInfer<TKey>>>;
  /**
   * What the agent remembers between runs. It is used when a prompt has a `thread` or a `user`, such
   * as `{ prompt, thread, user }`.
   */
  readonly memory?: Memory;
  /**
   * Keeps long runs and conversations small. Once the messages have about `tokens` tokens, or a
   * model says that they are too long, short notes replace old and long results in what the model
   * gets, and never in what is saved. The model can read them again with a tool named `reread`; list
   * it in `plan.tools` if you use that. The last results, errors, loaded skills and results of
   * `hosted` tools stay whole. With a `model`, older messages of the run are summed up in the
   * background. Messages from `plan` are sent as they are.
   */
  readonly compact?: Compact;
  /** What the agent's own functions need. The needs of its tools, skills and guards are added. */
  readonly needs?: readonly TKey[];
  /** The shape of the answer. The model gets another try if it does not fit. */
  readonly output?: TOutput;
  /**
   * Has each answer judged, and goes on while something is missing. The reply says in `goal` whether
   * it was reached, also when the tries ran out.
   */
  readonly goal?: Goal<Pick<TDeps, TKey>, Out<TOutput>>;
  /** Settings of the model, such as the temperature, and `extra` for one provider. */
  readonly settings?: Settings;
  /**
   * When to give up. 20 steps by default. `cost` needs models with a price, see `priced`. Tokens and
   * cost are checked before each call of a model, so the last one can go over. Subagents have
   * separate limits.
   */
  readonly limit?: { readonly steps?: number; readonly tokens?: number; readonly cost?: number };
  /** Runs before each step, and can change the messages, model or tools for it. */
  readonly plan?: (at: Progress & Setup<Pick<TDeps, TKey>>) => Plan | Promise<Plan>;
  /** Asks a person before a run: always, or when the function returns true. */
  readonly approve?: Dynamic<Pick<TDeps, TKey>, boolean>;
} & Options;
