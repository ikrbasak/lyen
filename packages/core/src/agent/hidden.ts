import type { Job } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { Choice } from '#src/agent/model';
import { discovered, toolbox } from '#src/agent/search';
import { locked } from '#src/agent/skill';

/** The tools that the model cannot use yet. */
export type Hidden = {
  readonly has: (name: string) => boolean;
  /** What the model must do first. */
  readonly why: (name: string) => string;
};

/**
 * Finds the tools that the model cannot use yet, from the messages alone.
 *
 * @param job - The skills of the agent, and its search.
 * @param messages - The conversation so far.
 * @returns The hidden tools.
 */
export function hide(job: Job, messages: readonly Message[]): Hidden {
  const { skills, search } = job;
  const closed = locked(skills, messages);
  const found = search && discovered(messages);
  return {
    has: (name): boolean =>
      closed.has(name) || (search?.covers.has(name) === true && found?.has(name) === false),
    why: (name): string => {
      const skill = closed.get(name);
      return skill === undefined
        ? `Find "${name}" with "${toolbox}" before you use it`
        : `Load the skill "${skill}" before you use "${name}"`;
    },
  };
}

/**
 * Rejects a plan that makes the model use a tool it cannot see. A provider
 * would do the same with an error that is harder to read.
 *
 * @param job - The agent.
 * @param hidden - What {@link hide} returned.
 * @param choice - What the plan chose.
 */
export function permit(job: Job, hidden: Hidden, choice: Choice): void {
  const { id, search } = job;
  const name = typeof choice === 'object' ? choice.tool : undefined;
  if (name !== undefined && search?.covers.has(name) === true && hidden.has(name)) {
    throw new Error(
      `Agent "${id}" cannot choose "${name}" before it is found. Add it to \`search.always\``,
    );
  }
}
