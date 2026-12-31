import { isgate } from '#src/tool/exec';
import type { Unit } from '#src/tool/exec';

/** A workflow or graph that can go back to an earlier step. */
export type Rewind = {
  readonly steps: readonly string[];
  /** Makes the progress as it was before a step, from all that was saved, oldest first. */
  readonly rewind: (at: number, states: readonly unknown[]) => unknown;
};

function isrewind(tool: object): tool is Rewind {
  return 'steps' in tool && 'rewind' in tool;
}

export function unreached(step: string | undefined): Error {
  return new Error(`The run has not reached the step "${step}"`);
}

/**
 * Finds the progress a run had before a step.
 *
 * @param tool - A workflow or graph.
 * @param step - One of its steps.
 * @param states - All progress that was saved, oldest first.
 * @returns The progress to go on from.
 */
export function rewind(tool: Unit, step: string, states: readonly unknown[]): unknown {
  if (!isrewind(tool)) {
    throw new Error(`"${tool.id}" has no steps`);
  }
  const at = tool.steps.indexOf(step);
  if (at === -1) {
    throw new Error(`"${tool.id}" has no step "${step}", only ${tool.steps.join(', ')}`);
  }
  const gate = states.at(-1);
  if (!isgate(gate)) {
    return tool.rewind(at, states);
  }
  // It was approved already, so nobody has to do that again.
  const inner = states.map((state) => (isgate(state) ? state.state : state));
  return { ...gate, state: tool.rewind(at, inner) };
}
