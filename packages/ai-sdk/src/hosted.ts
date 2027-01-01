import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { Block, HostedSpec, HostedTool, Message } from '@lyen/core';

/** A tool of an AI SDK provider that the provider runs itself, such as `openai.tools.webSearch()`. */
export type ProviderTool = {
  readonly type: 'provider';
  readonly isProviderExecuted: true;
  readonly id: `${string}.${string}`;
  readonly args: Readonly<Record<string, unknown>>;
  readonly supportsDeferredResults?: boolean | undefined;
};

/** Settings of {@link hosted}. */
export type HostedOptions = {
  /**
   * The names of the providers that can run it. By default the one in the id of the tool. Set it if
   * you gave your provider another name.
   */
  readonly providers?: readonly string[];
};

// Azure has the tools of OpenAI under different ids.
const also: Readonly<Record<string, readonly string[]>> = { openai: ['azure'] };

/**
 * Lets an agent use a tool that the provider of its model runs, such as a web
 * search. A tool that you have to run yourself, such as a shell, is a compile
 * error.
 *
 * A model of another provider does not see the tool and works without it. Give
 * an agent with several providers one tool of each, under different names.
 *
 * @param tool - The tool, from the `tools` of an AI SDK provider.
 * @param opts - Which providers can run it.
 * @returns The tool for `hosted` of an agent.
 *
 * @example
 * ```ts
 * const chat = agent({
 *   ...rest,
 *   model: adapt(openai("gpt-6.2-sol")),
 *   hosted: { web: hosted(openai.tools.webSearch()) },
 * });
 * const { text, sources } = await app.run("chat", "What is new in Node?");
 * ```
 */
export function hosted(tool: ProviderTool, opts: HostedOptions = {}): HostedTool {
  const { id: kind, args, supportsDeferredResults: late = false } = tool;
  const name = kind.slice(0, kind.indexOf('.'));
  const { providers = [name, ...(also[name] ?? [])] } = opts;
  return { kind, args, providers, late };
}

/** Who answers behind a model, since a gateway has models of many vendors. */
export type Vendor = {
  /** Marks what it ran, so that no other gets it back. */
  readonly by: string;
  readonly runs: (tool: HostedSpec) => boolean;
};

/**
 * Finds out who answers behind a model.
 *
 * @param source - The model.
 * @returns Its vendor.
 */
export function vendor(source: LanguageModelV4): Vendor {
  const { provider, modelId } = source;
  const at = modelId.indexOf('/');
  const words = new Set(`${provider}/${modelId}`.toLowerCase().split(/[^a-z\d]+/u));
  const whole = provider.toLowerCase();
  return {
    by: at === -1 ? provider : `${provider}/${modelId.slice(0, at)}`,
    runs: ({ providers }) =>
      providers.some((name) => {
        const own = name.toLowerCase();
        return words.has(own) || whole === own || whole.startsWith(`${own}.`);
      }),
  };
}

/**
 * Finds the calls and results that a provider can read back: those it ran
 * itself, in pairs, and calls that it is still working on. Providers refuse a
 * call without a result, and each other's calls.
 *
 * @param messages - The conversation.
 * @param by - The provider.
 * @returns The blocks to send.
 */
export function readable(messages: readonly Message[], by: string): ReadonlySet<Block> {
  const kept = new Set<Block>();
  const open = new Map<string, Block>();
  for (const { role, content } of messages) {
    // Its turn is over once someone else speaks.
    if (role === 'user') {
      open.clear();
    }
    for (const block of role === 'assistant' ? content : []) {
      if (block.type === 'call' && block.by === by) {
        open.set(block.id, block);
      }
      if (block.type === 'result' && block.by === by) {
        const call = open.get(block.id);
        open.delete(block.id);
        if (call && block.edited !== true) {
          kept.add(call).add(block);
        }
      }
    }
  }
  return new Set([...kept, ...open.values()]);
}
