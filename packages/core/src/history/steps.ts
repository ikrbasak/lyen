import { brief, plain } from '#src/history/tidy';
import type { Filter } from '#src/history/tidy';
import type { Writer } from '#src/history/writer';
import { ordered } from '#src/run/id';
import type { PastUsage } from '#src/service/archive';
import type { Span, Tracer } from '#src/service/trace';

function used({ input, output, cost }: Readonly<Record<string, unknown>>): PastUsage {
  return {
    input: typeof input === 'number' ? input : 0,
    output: typeof output === 'number' ? output : 0,
    ...(typeof cost === 'number' && { cost }),
  };
}

// Writes each call as a step.
export function createSteps(out: Pick<Writer, 'step'>, keep: Filter): Tracer {
  const newid = ordered();
  const ids = new WeakMap<Span, string>();
  const tracer: Tracer = {
    start: ({ name, run, kind, input, parent }) => {
      const id = newid();
      const above = parent && ids.get(parent);
      const step = {
        id,
        run,
        name: plain(name),
        kind,
        began: Date.now(),
        ...(above !== undefined && { parent: above }),
      };
      // The request of a model repeats the whole conversation, which the steps before it have.
      const given = kind === 'model' ? undefined : input;
      const span: Span = {
        end: (more, output) => {
          out.step({
            ...step,
            status: more?.suspended === true ? 'paused' : 'done',
            time: Date.now(),
            ...(kind === 'model' && { usage: used(more ?? {}) }),
            ...keep.content({ input: given, data: brief(kind, output) }),
          });
        },
        fail: (error) => {
          out.step({
            ...step,
            status: 'failed',
            time: Date.now(),
            error: keep.error(error instanceof Error ? error.message : String(error)),
            ...keep.content({ input: given }),
          });
        },
      };
      ids.set(span, id);
      return span;
    },
  };
  return tracer;
}
