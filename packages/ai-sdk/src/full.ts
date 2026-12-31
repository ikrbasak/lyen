// What providers say when a request is longer than the context of the model.
// There is no shared code for it, and a gateway passes on what others wrote.
const signs = [
  // OpenAI, Azure, Groq and most that copy their API
  /context_length_exceeded/iu,
  // Anthropic
  /prompt is too long/iu,
  /exceeds? (?:the )?context (?:limit|window|length|size)/iu,
  // OpenAI, DeepSeek, OpenRouter, vLLM and xAI
  /maximum (?:context|prompt) length/iu,
  // Google
  /input token count.*exceeds the maximum/iu,
  // Amazon Bedrock
  /input is too long for (?:the )?requested model/iu,
  // Cohere
  /too many tokens: size limit exceeded/iu,
  // Llama.cpp
  /exceeds the available context size/iu,
] as const;

const cfg = { busy: 429, depth: 3 } as const;

function pieces(value: object): readonly unknown[] {
  const all = new Map<string, unknown>(Object.entries(value));
  const message: unknown = value instanceof Error ? value.message : all.get('message');
  // The request is part of some errors, and may hold any of these words itself.
  return [message, all.get('code'), all.get('type'), all.get('responseBody')];
}

function inner(value: object): readonly unknown[] {
  const cause = value instanceof Error ? value.cause : undefined;
  return 'error' in value ? [cause, value.error] : [cause];
}

/**
 * Whether a provider rejected a request because it is too long.
 *
 * @param error - What it threw or sent.
 * @param depth - How many errors inside of errors to look at.
 * @returns Whether a shorter request could work.
 */
export function isfull(error: unknown, depth: number = cfg.depth): boolean {
  if (typeof error === 'string') {
    return signs.some((sign) => sign.test(error));
  }
  if (typeof error !== 'object' || error === null || depth === 0) {
    return false;
  }
  // A limit per minute can speak of tokens too, but waiting is what helps there.
  if ('statusCode' in error && error.statusCode === cfg.busy) {
    return false;
  }
  const texts = pieces(error).filter((part) => typeof part === 'string');
  return (
    texts.some((text) => signs.some((sign) => sign.test(text))) ||
    inner(error).some((part) => isfull(part, depth - 1))
  );
}
