import { isstate } from '#src/agent/crew';
import { lasting } from '#src/agent/goal';
import { ismessages } from '#src/agent/heard';
import type { State } from '#src/agent/job';
import type { Message } from '#src/agent/message';
import type { Begun } from '#src/run/tape';
import { isgate } from '#src/tool/exec';

// Where the agent of a run stands, unless a person must approve the run first.
export function agentof(state: unknown): State | undefined {
  const inner = isgate(state) ? state.state : state;
  return isstate(inner) ? inner : undefined;
}

// All messages of a run so far, as memory would keep them.
export function whole({ input, state }: Begun): readonly Message[] {
  const agent = agentof(state);
  const given = ismessages(input) ? input.messages : [];
  return [...(agent?.input ?? given), ...lasting(agent?.messages ?? [])];
}
