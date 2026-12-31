import { textof } from '#src/agent/message';
import type { Model, ModelRequest, Reason, Usage } from '#src/agent/model';
import { ask } from '#src/agent/step';
import type { Scope } from '#src/run/scope';

type Question = {
  readonly rules: readonly string[];
  /** What to decide about. It is sent as JSON, apart from the rules. */
  readonly data: unknown;
  readonly format: ModelRequest['format'];
};

function islist(value: Model | readonly Model[]): value is readonly Model[] {
  return Array.isArray(value);
}

/**
 * Lets a model decide something. Nobody who streams the run sees the answer.
 *
 * @param model - The model, or several to try in order.
 * @param question - The rules, the data and the shape of the answer.
 * @param scope - The run it is part of.
 * @returns What the model wrote, unchecked, and what it used, and why it stopped.
 */
export async function decide(
  model: Model | readonly Model[],
  question: Question,
  scope: Scope,
): Promise<{ readonly text: string; readonly usage: Usage; readonly reason: Reason }> {
  const { rules, data, format } = question;
  const { blocks, usage, reason } = await ask(
    islist(model) ? model : [model],
    {
      messages: [
        { role: 'system', content: rules.join('\n') },
        { role: 'user', content: JSON.stringify(data) },
      ],
      tools: [],
      choice: 'none',
      format,
      settings: { temperature: 0 },
      signal: scope.signal,
    },
    { ...scope, emit: undefined },
  );
  return { text: textof({ role: 'assistant', content: blocks }), usage, reason };
}
