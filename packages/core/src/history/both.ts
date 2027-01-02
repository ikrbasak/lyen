import type { Span, Tracer } from '#src/service/trace';

// Tells two tracers the same. The first one surrounds the work.
export function both(one: Tracer, two: Tracer): Tracer {
  const pairs = new WeakMap<Span, readonly [Span, Span]>();
  const tracer: Tracer = {
    start: (opts) => {
      const [left, right] = (opts.parent && pairs.get(opts.parent)) ?? [];
      const first = one.start({ ...opts, parent: left });
      const second = two.start({ ...opts, parent: right });
      const span: Span = {
        end: (...args) => {
          first.end(...args);
          second.end(...args);
        },
        fail: (error) => {
          first.fail(error);
          second.fail(error);
        },
        within: async (work) => (first.within ? first.within(work) : work()),
      };
      pairs.set(span, [first, second]);
      return span;
    },
    rate: (rated) => {
      one.rate?.(rated);
      two.rate?.(rated);
    },
  };
  return tracer;
}
