import type { Block } from '#src/agent/message';
import type { Model, ModelPart, ModelRequest, Reason, Usage } from '#src/agent/model';
import { within } from '#src/service/trace';
import type { Scope } from '#src/run/scope';

export type Step = {
  readonly blocks: readonly Block[];
  readonly reason: Reason;
  readonly usage: Usage;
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

type Piece = Exclude<ModelPart, { type: 'finish' }>;

// Joins the pieces of one text into one block. `same` tells whether the piece
// belongs to the block before it.
function join(blocks: Block[], part: Piece, same: boolean): void {
  if (part.type === 'call') {
    blocks.push(part);
    return;
  }
  const last = blocks.at(-1);
  const old = same && last?.type === part.type ? last : undefined;
  const meta = part.meta ?? old?.meta;
  const block: Block = {
    type: part.type,
    text: (old?.text ?? '') + part.text,
    ...(meta !== undefined && { meta }),
  };
  blocks.splice(old ? -1 : blocks.length, 1, block);
}

/**
 * Puts the parts of an answer together.
 *
 * @returns The blocks so far, and a function that adds a part to them.
 */
export function collect(): {
  readonly blocks: readonly Block[];
  readonly add: (part: Piece) => void;
} {
  const blocks: Block[] = [];
  const at: { block?: string | undefined } = {};
  return {
    blocks,
    add: (part): void => {
      if (part.type === 'call') {
        join(blocks, part, false);
        return;
      }
      join(blocks, part, part.block === at.block);
      at.block = part.block;
    },
  };
}

async function call(model: Model, req: ModelRequest, scope: Scope): Promise<Step> {
  const { blocks, add: put } = collect();
  const message = crypto.randomUUID();
  let reason: Reason = 'other';
  let usage = nothing;
  for await (const part of model.stream(req)) {
    // For models that ignore the signal.
    req.signal.throwIfAborted();
    if (part.type === 'finish') {
      ({ reason, usage } = part);
    } else {
      put(part);
      if (part.type !== 'call' && part.text !== '') {
        scope.emit?.({ type: part.type, text: part.text, message, path: scope.path });
      }
    }
  }
  return { blocks, reason, usage };
}

async function traced(model: Model, req: ModelRequest, scope: Scope): Promise<Step> {
  const span = scope.trace?.start({
    name: model.id,
    kind: 'model',
    input: req,
    run: scope.id,
    parent: scope.span,
    data: { messages: req.messages.length, tools: req.tools.length },
  });
  try {
    const step = await within(span, async () => call(model, req, scope));
    span?.end({ ...step.usage, reason: step.reason }, { role: 'assistant', content: step.blocks });
    return step;
  } catch (error) {
    span?.fail(error);
    throw error;
  }
}

/**
 * Asks the first model that works. A model that fails after it has sent text is
 * not replaced, because the text cannot be taken back.
 *
 * @param models - The models to try, in order.
 * @param req - The request.
 * @param scope - The run it is part of.
 * @returns The answer.
 */
export async function ask(
  models: readonly Model[],
  req: ModelRequest,
  scope: Scope,
): Promise<Step> {
  let sent = false;
  const inner: Scope = {
    ...scope,
    emit: (event) => {
      sent = true;
      scope.emit?.(event);
    },
  };
  for (const [at, model] of models.entries()) {
    try {
      return await traced(model, req, inner);
    } catch (error) {
      if (sent || scope.signal.aborted || at === models.length - 1) {
        throw error;
      }
      scope.log.warn(
        { model: model.id, run: scope.id, err: error },
        'Model failed, trying the next',
      );
    }
  }
  throw new Error('The agent has no model');
}
