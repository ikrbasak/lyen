import type { LanguageModelV4, SpeechModelV4, TranscriptionModelV4 } from '@ai-sdk/provider';
import { isjson } from '#src/json';
import type { Api } from '#src/types';

type Make = (opts: Readonly<Record<string, unknown>>) => ((id: string) => LanguageModelV4) & Voices;

/** The models of a provider that have to do with sound. */
export type Voices = {
  readonly speech: (id: string) => SpeechModelV4;
  readonly transcription: (id: string) => TranscriptionModelV4;
};

function ismake(value: unknown): value is Make {
  return typeof value === 'function';
}

// The type files of the providers only compile with `skipLibCheck`, so they are
// loaded by a name that the compiler does not follow.
async function load(from: string, name: string): Promise<Make> {
  const all: unknown = await import(`@ai-sdk/${from}`);
  const make: unknown = isjson(all) ? all[name] : undefined;
  if (!ismake(make)) {
    throw new Error(`@ai-sdk/${from} has no ${name}`);
  }
  return make;
}

type Kind = {
  readonly from: string;
  readonly make: string;
  readonly path: string;
  readonly id: string;
};

const kinds: Readonly<Record<Api, Kind>> = {
  openai: {
    from: 'openai',
    make: 'createOpenAI',
    path: '/v1',
    id: 'gpt-6.2-sol',
  },
  compatible: {
    from: 'openai-compatible',
    make: 'createOpenAICompatible',
    path: '/v1',
    id: 'some',
  },
  anthropic: {
    from: 'anthropic',
    make: 'createAnthropic',
    path: '/v1',
    id: 'claude-sonnet-5-6',
  },
  google: {
    from: 'google',
    make: 'createGoogle',
    path: '/v1beta',
    id: 'gemini-3.8-flash',
  },
};

// What only OpenAI-compatible providers have to be told.
const more = { name: 'local', includeUsage: true } as const;

/**
 * Connects the real package of the AI SDK to a server of {@link serve}.
 *
 * @param api - Which provider.
 * @param url - The address of the server.
 * @returns One of its models.
 */
export async function connect(api: Api, url: string): Promise<LanguageModelV4> {
  const { from, make, path, id } = kinds[api];
  const create = await load(from, make);
  const own = api === 'compatible' ? more : {};
  return create({ apiKey: 'test', baseURL: `${url}${path}`, ...own })(id);
}

/**
 * Connects the real package of OpenAI to a server of {@link serveVoice}.
 *
 * @param url - The address of the server.
 * @returns Its models for sound.
 */
export async function connectVoice(url: string): Promise<Voices> {
  const create = await load('openai', 'createOpenAI');
  return create({ apiKey: 'test', baseURL: `${url}/v1` });
}
