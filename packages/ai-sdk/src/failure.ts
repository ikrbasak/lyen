import type { LanguageModelV4FinishReason } from '@ai-sdk/provider';

// What decides whether to try again, and whether the request was too long.
function about(from: object): { statusCode?: unknown; isRetryable?: unknown } {
  return {
    ...('statusCode' in from && { statusCode: from.statusCode }),
    ...('isRetryable' in from && { isRetryable: from.isRetryable }),
  };
}

/**
 * Makes an error of what a provider sent in the middle of a stream. Most send
 * an object that is none, which would read as `[object Object]` in a log.
 *
 * @param from - What it sent.
 * @returns The error, with what was sent as its `cause`.
 */
export function failure(from: unknown): Error {
  if (from instanceof Error) {
    return from;
  }
  if (typeof from !== 'object' || from === null) {
    return new Error(String(from), { cause: from });
  }
  const message = 'message' in from ? String(from.message) : JSON.stringify(from);
  return Object.assign(new Error(message, { cause: from }), about(from));
}

/**
 * Keeps the request out of logs. The errors of the AI SDK carry all that was sent, and a logger
 * writes each field of an error that it can list. So the conversation would be in the log.
 *
 * @param error - What the provider threw. Code that reads the field by its name still gets it.
 * @returns The same error.
 */
export function quiet(error: unknown): unknown {
  if (error instanceof Error && 'requestBodyValues' in error) {
    Reflect.defineProperty(error, 'requestBodyValues', { enumerable: false });
  }
  return error;
}

/**
 * Asks a provider, and keeps the request out of logs if that fails.
 *
 * @param ask - Calls the provider.
 * @returns What it answered.
 */
export async function calmly<TData>(ask: () => PromiseLike<TData>): Promise<TData> {
  try {
    return await ask();
  } catch (error) {
    throw quiet(error);
  }
}

/**
 * Tells an answer that broke off from a whole one. A connection can also end as
 * if all was sent, so providers note that the last event never came.
 *
 * @param reason - Why the answer ended.
 * @returns The error, if it is not the end of an answer.
 */
export function broken(reason: LanguageModelV4FinishReason): Error | undefined {
  const { unified, raw } = reason;
  if (unified === 'interrupted') {
    return new Error('The answer of the model broke off before its end');
  }
  return unified === 'error'
    ? new Error(`The model could not finish its answer: ${raw ?? 'no reason given'}`)
    : undefined;
}

/**
 * Tells that a model cannot do what it was asked to. Some providers only say so once they are asked.
 *
 * @param error - What the provider threw.
 * @returns Whether another way may work.
 */
export function unable(error: unknown): boolean {
  return error instanceof Error && error.name === 'AI_UnsupportedFunctionalityError';
}
