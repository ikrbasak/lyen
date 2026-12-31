import type { Block, Message } from '#src/agent/message';
import type { Model, ModelPart, ModelRequest, Reason } from '#src/agent/model';
import { hash } from '#src/agent/stable';
import { collect, nothing } from '#src/agent/step';
import type { Cache } from '#src/service/cache';
import { silent } from '#src/service/log';
import type { Logger } from '#src/service/log';

/** What {@link cached} takes. */
export type CachedOptions = {
  /** Where answers are kept, for example the cache of the app. */
  readonly cache: Cache;
  /** How many milliseconds an answer is kept. */
  readonly ttl: number;
  /**
   * Separates answers, for example the id of a customer. Without it, equal requests share an
   * answer, whoever sends them. Set it too if two models have the same `id` but answer differently.
   */
  readonly key?: string;
  /** Hears about a cache that fails, and about hits at level `debug`. Without it, nobody does. */
  readonly log?: Logger;
};

type Kept = { readonly reason: Reason; readonly blocks: readonly Block[] };

// These end a complete answer. Any other could be better the next time.
const complete = new Set<unknown>(['stop', 'calls'] satisfies Reason[]);

function isblock(value: unknown): value is Block {
  if (typeof value !== 'object' || value === null || !('type' in value)) {
    return false;
  }
  if (value.type === 'call') {
    return (
      'id' in value &&
      typeof value.id === 'string' &&
      'name' in value &&
      typeof value.name === 'string'
    );
  }
  return (
    (value.type === 'text' || value.type === 'reasoning') &&
    'text' in value &&
    typeof value.text === 'string'
  );
}

// Another version of Lyen, or another program, may have written the value.
function iskept(value: unknown): value is Kept {
  return (
    typeof value === 'object' &&
    value !== null &&
    'reason' in value &&
    complete.has(value.reason) &&
    'blocks' in value &&
    Array.isArray(value.blocks) &&
    value.blocks.every((block) => isblock(block))
  );
}

// A provider rejects a conversation with two calls of the same id. A kept call
// cannot get a new one, because its `meta` can point to the old one.
function clashes(blocks: readonly Block[], messages: readonly Message[]): boolean {
  const used = new Set(
    messages.flatMap(({ role, content }) =>
      role === 'assistant'
        ? content.flatMap((block) => (block.type === 'call' ? block.id : []))
        : [],
    ),
  );
  return blocks.some((block) => block.type === 'call' && used.has(block.id));
}

function* replay({ blocks, reason }: Kept): Generator<ModelPart> {
  for (const [at, block] of blocks.entries()) {
    yield block.type === 'call' ? block : { ...block, block: String(at) };
  }
  yield { type: 'finish', reason, usage: nothing };
}

async function keyof(id: string, group: string | undefined, req: ModelRequest): Promise<string> {
  const { signal: _signal, ...rest } = req;
  return `model/${await hash({ id, group, ...rest })}`;
}

/**
 * Keeps the answers of a model, and gives them again when it gets the same
 * request: the same messages, tools, choice, format and settings. It is a model
 * itself, so it fits wherever one does, such as in a list or in `plan`.
 *
 * Only complete answers are kept, never failed, stopped, filtered or cut off
 * ones. A kept answer is streamed block by block. Its usage is zero, because
 * nothing was spent, so it does not count for `limit.tokens`; `limit.steps`
 * still counts it. If the cache fails, the model is asked and the run goes on.
 * Pass `log` to hear about that.
 *
 * @param model - The model to ask when there is no answer yet.
 * @param opts - Where and how long to keep answers.
 * @returns A model with the same `id`.
 *
 * @example
 * ```ts
 * const support = agent({
 *   ...rest,
 *   needs: ["customer"],
 *   model: ({ deps }) => cached(model, { cache, ttl: 60_000, key: deps.customer.id, log }),
 * });
 * ```
 */
export function cached(model: Model, opts: CachedOptions): Model {
  const { cache, ttl, key: group, log = silent } = opts;
  const { id } = model;

  // A cache only saves time and money, so a failing one must not fail the run.
  async function soft<TData>(work: () => Promise<TData>): Promise<TData | undefined> {
    try {
      return await work();
    } catch (error) {
      log.warn({ model: id, err: error }, 'Cache failed');
      return undefined;
    }
  }

  const res: Model = {
    id,
    async *stream(req): AsyncGenerator<ModelPart> {
      const key = await soft(async () => keyof(id, group, req));
      const old = key === undefined ? undefined : await soft(async () => cache.get(key));
      if (iskept(old) && !clashes(old.blocks, req.messages)) {
        log.debug({ model: id }, 'Model answer was cached');
        yield* replay(old);
        return;
      }
      const { blocks, add } = collect();
      let reason: Reason = 'other';
      for await (const part of model.stream(req)) {
        if (part.type === 'finish') {
          ({ reason } = part);
        } else {
          add(part);
        }
        yield part;
      }
      if (key !== undefined && complete.has(reason) && !req.signal.aborted) {
        await soft(async () => cache.set(key, { reason, blocks } satisfies Kept, ttl));
      }
    },
  };
  return res;
}
