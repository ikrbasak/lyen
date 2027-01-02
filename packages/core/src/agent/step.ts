import { teller } from '#src/agent/hosted';
import type { Block } from '#src/agent/message';
import type { Model, ModelPart, ModelRequest, Reason, Usage } from '#src/agent/model';
import { ContextError } from '#src/run/error';
import { within } from '#src/service/trace';
import type { Scope } from '#src/run/scope';

export type Step = {
  readonly blocks: readonly Block[];
  readonly reason: Reason;
  readonly usage: Usage;
  /** What has checked the answer so far, if that was asked for. */
  readonly filter?: Filter | undefined;
};

/** Checks an answer while it is written, and tells what passed. */
export type Filter = {
  /** Takes a piece of the text in the block at a place. Returns whether to go on reading. */
  readonly push: (text: string, at: number) => Promise<boolean>;
  /** Returns the checked answer once it is complete, or rejects if a guard refused it. */
  readonly end: (blocks: readonly Block[]) => Promise<readonly Block[]>;
};

export const nothing: Usage = { input: 0, output: 0, cached: 0 };

function sum(left: number | undefined, right: number | undefined): number | undefined {
  return left === undefined && right === undefined ? undefined : (left ?? 0) + (right ?? 0);
}

export function add(left: Usage, right: Usage): Usage {
  const written = sum(left.written, right.written);
  const cost = sum(left.cost, right.cost);
  return {
    input: left.input + right.input,
    output: left.output + right.output,
    cached: left.cached + right.cached,
    ...(written !== undefined && { written }),
    ...(cost !== undefined && { cost }),
  };
}

type Piece = Exclude<ModelPart, { type: 'finish' | 'warning' }>;

type Words = Extract<Piece, { type: 'text' | 'reasoning' }>;

// Joins the pieces of one text into one block. `at` is the place of the block
// that the piece belongs to. Returns the place of the block it is in now.
function join(blocks: Block[], part: Words, at: number): number {
  const last = blocks[at];
  const old = last?.type === part.type ? last : undefined;
  const meta = part.meta ?? old?.meta;
  const block: Block = {
    type: part.type,
    text: (old?.text ?? '') + part.text,
    ...(meta !== undefined && { meta }),
  };
  const place = old ? at : blocks.length;
  blocks[place] = block;
  return place;
}

/**
 * Puts the parts of an answer together.
 *
 * @returns The blocks so far, and a function that adds a part to them.
 */
export function collect(): {
  readonly blocks: readonly Block[];
  /** Returns the place of its block. */
  readonly add: (part: Piece) => number;
} {
  const blocks: Block[] = [];
  const now: { block?: string | undefined; at: number } = { at: -1 };
  return {
    blocks,
    add: (part): number => {
      if (part.type === 'text' || part.type === 'reasoning') {
        now.at = join(blocks, part, part.block === now.block ? now.at : -1);
        now.block = part.block;
        return now.at;
      }
      // A source can come in the middle of a text, which stays one block.
      now.at = part.type === 'source' ? now.at : -1;
      return blocks.push(part) - 1;
    },
  };
}

type Make = ((scope: Scope) => Filter) | undefined;

async function call(model: Model, req: ModelRequest, scope: Scope, make: Make): Promise<Step> {
  const filter = make?.(scope);
  const { blocks, add: put } = collect();
  const { tell, close } = teller(scope, req.hosted);
  let reason: Reason = 'other';
  let usage = nothing;
  for await (const part of model.stream(req)) {
    // For models that ignore the signal.
    req.signal.throwIfAborted();
    if (part.type === 'finish') {
      ({ reason, usage } = part);
    } else if (part.type === 'warning') {
      scope.log.warn({ model: model.id, run: scope.id }, part.text);
    } else {
      const at = put(part);
      if (!filter) {
        tell(part);
      } else if (part.type === 'text' && !(await filter.push(part.text, at))) {
        break;
      }
    }
  }
  if (!filter) {
    close(blocks);
  }
  return { blocks, reason, usage, filter };
}

async function traced(model: Model, req: ModelRequest, scope: Scope, make: Make): Promise<Step> {
  const span = scope.trace?.start({
    name: model.id,
    kind: 'model',
    input: req,
    run: scope.id,
    parent: scope.span,
    tags: scope.tags,
    data: { messages: req.messages.length, tools: req.tools.length },
  });
  try {
    const step = await within(span, async () => call(model, req, scope, make));
    const hosted = step.blocks.filter((block) => block.type === 'call' && block.by !== undefined);
    const { usage, reason, blocks: content } = step;
    span?.end(
      { ...usage, reason, ...(hosted.length > 0 && { hosted: hosted.length }) },
      { role: 'assistant', content },
    );
    return step;
  } catch (error) {
    span?.fail(error);
    throw error;
  }
}

/** Makes a shorter request, unless there is none. */
export type Again = (model: Model) => Promise<ModelRequest | undefined>;

type More = {
  /** Asked for another request when this one is too long for a model. */
  readonly again?: Again | undefined;
  /** Makes what checks an answer while it is written. It then also tells who streams. */
  readonly make?: Make;
};

/**
 * Asks the first model that works. A model that fails after it has sent text is
 * not replaced, because the text cannot be taken back.
 *
 * @param models - The models to try, in order.
 * @param first - The request.
 * @param scope - The run it is part of.
 * @param more - What to do when it is too long, and what checks the answer.
 * @returns The answer.
 */
export async function ask(
  models: readonly Model[],
  first: ModelRequest,
  scope: Scope,
  more: More = {},
): Promise<Step> {
  const { again, make } = more;
  let sent = false;
  let req = first;
  const inner: Scope = {
    ...scope,
    emit: (event) => {
      // Without someone to tell, the text waits for its check and can still be replaced.
      sent = scope.emit !== undefined;
      scope.emit?.(event);
    },
  };
  const left = [...models];
  for (let [model] = left; model; [model] = left) {
    try {
      return await traced(model, req, inner, make);
    } catch (error) {
      const over = sent || scope.signal.aborted;
      const next = !over && error instanceof ContextError ? await again?.(model) : undefined;
      if (over || (!next && left.length === 1)) {
        throw error;
      }
      if (next) {
        req = next;
      } else {
        left.shift();
        scope.log.warn(
          { model: model.id, run: scope.id, err: error },
          'Model failed, trying the next',
        );
      }
    }
  }
  throw new Error('The agent has no model');
}
