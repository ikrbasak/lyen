import type { LanguageModelV4 } from '@ai-sdk/provider';
import type { Model } from '@lyen/core';
import { adapt } from '#src/adapt';
import type { AdaptOptions } from '#src/adapt';

/** The part of an AI SDK provider or gateway that is needed to get a model. */
export type Provider = {
  languageModel(id: string): LanguageModelV4;
};

// The ids a provider knows, so that editors can suggest them.
type Known<TProvider> = TProvider extends (id: infer TId, ...rest: never[]) => unknown
  ? Extract<TId, string>
  : string;

/** The names a {@link router} takes: a key, a slash, and the id of a model. */
export type Name<TProviders> = {
  readonly [TKey in keyof TProviders & string]: `${TKey}/${Known<TProviders[TKey]>}`;
}[keyof TProviders & string];

/**
 * Picks models by name from several providers and gateways. A name whose
 * provider was not passed is a compile error, and throws at run time.
 *
 * @param providers - AI SDK providers by the key to use in names.
 * @param opts - How the models get files. Use `adapt` for a model that needs other settings.
 * @returns A function that returns the model with a name.
 *
 * @example
 * ```ts
 * const model = router({ openai, anthropic, openrouter });
 * const chat = agent({
 *   id: "chat",
 *   name: "Chat",
 *   description: "Answers questions",
 *   // The second one is used when the first one fails.
 *   model: [model("anthropic/claude-sonnet-5-6"), model("openrouter/openai/gpt-5")],
 *   instructions: "Be brief.",
 * });
 * ```
 */
export function router<TProviders extends Readonly<Record<string, Provider>>>(
  providers: TProviders,
  opts: AdaptOptions = {},
): (name: Name<TProviders>) => Model {
  return (name) => {
    // Only the first slash counts, because gateways have slashes in their ids.
    const at = name.indexOf('/');
    const key = name.slice(0, at);
    const provider = Object.hasOwn(providers, key) ? providers[key] : undefined;
    if (!provider) {
      throw new Error(`No provider for "${name}". Known: ${Object.keys(providers).join(', ')}`);
    }
    return adapt(provider.languageModel(name.slice(at + 1)), opts);
  };
}
