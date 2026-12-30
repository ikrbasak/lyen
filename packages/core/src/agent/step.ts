import type { Block } from '#src/agent/message';
import type { Model, ModelPart, ModelRequest, Reason, Usage } from '#src/agent/model';
import type { Scope } from '#src/run/scope';

export interface Step {
  readonly blocks: readonly Block[];
  readonly reason: Reason;
  readonly usage: Usage;
}

export const nothing: Usage = { input: 0, output: 0, cached: 0 };

export function add(left: Usage, right: Usage): Usage {
  return {
    input: left.input + right.input,
    output: left.output + right.output,
    cached: left.cached + right.cached,
  };
}

// Joins the pieces of one text into one block.
function join(blocks: Block[], part: Exclude<ModelPart, { type: 'finish' }>): void {
  const last = blocks.at(-1);
  if (part.type === 'call' || last?.type !== part.type) {
    blocks.push(part);
    return;
  }
  const meta = part.meta ?? last.meta;
  blocks[blocks.length - 1] = {
    type: part.type,
    text: last.text + part.text,
    ...(meta !== undefined && { meta }),
  };
}

async function call(model: Model, req: ModelRequest, scope: Scope): Promise<Step> {
  const blocks: Block[] = [];
  let reason: Reason = 'other';
  let usage = nothing;
  for await (const part of model.stream(req)) {
    // For models that ignore the signal.
    req.signal.throwIfAborted();
    if (part.type === 'finish') {
      ({ reason, usage } = part);
    } else {
      join(blocks, part);
      if (part.type !== 'call' && part.text !== '') {
        scope.emit?.({ type: part.type, text: part.text, path: scope.path });
      }
    }
  }
  return { blocks, reason, usage };
}

async function traced(model: Model, req: ModelRequest, scope: Scope): Promise<Step> {
  const span = scope.trace?.start({
    name: model.id,
    kind: 'model',
    run: scope.id,
    parent: scope.span,
    data: { messages: req.messages.length, tools: req.tools.length },
  });
  try {
    const step = await call(model, req, scope);
    span?.end({ ...step.usage, reason: step.reason });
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
