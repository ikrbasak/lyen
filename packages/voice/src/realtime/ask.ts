import type { ModelRequest, Settings } from '@lyen/core';
import type { Json } from '#src/realtime/wire';

const cfg = { tokens: 4096 } as const;

const efforts = {
  none: 'minimal',
  low: 'low',
  medium: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  max: 'xhigh',
} as const;

function limits({ tokens, reasoning }: Settings): Json {
  return {
    ...(tokens !== undefined && { max_output_tokens: Math.min(tokens, cfg.tokens) }),
    ...(reasoning !== undefined && { reasoning: { effort: efforts[reasoning] } }),
  };
}

/**
 * Turns a request into the one of the Realtime API.
 *
 * @param req - The request.
 * @param instructions - The instructions in its messages.
 * @returns The settings of the answer.
 */
export function asked(req: ModelRequest, instructions: string): Json {
  const { tools, choice, settings } = req;
  return {
    output_modalities: ['audio'],
    instructions,
    tools: tools.map(({ name, description, input }) => ({
      type: 'function',
      name,
      description,
      parameters: input,
    })),
    tool_choice: typeof choice === 'string' ? choice : { type: 'function', name: choice.tool },
    ...limits(settings),
  };
}
