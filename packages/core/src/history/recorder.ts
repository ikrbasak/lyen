import { createSteps } from '#src/history/steps';
import { brief, filter, plain } from '#src/history/tidy';
import type { Clean } from '#src/history/tidy';
import { createWriter } from '#src/history/writer';
import type { Writer, WriterOptions } from '#src/history/writer';
import type { PastContent, PastRun, PastStatus } from '#src/service/archive';
import type { Tags, Tracer } from '#src/service/trace';
import type { WorkKind } from '#src/workload';

/** What became of a run. */
export type Told = {
  readonly id: string;
  readonly name: string;
  readonly kind: WorkKind;
  readonly status: PastStatus;
  readonly tags?: Tags | undefined;
  readonly error?: string | undefined;
  /** When it happened. Now by default. */
  readonly time?: number;
} & PastContent;

/** Writes the history of an app. `start` calls it. */
export type Recorder = {
  /** Notes that the status of a run has changed. */
  readonly tell: (run: Told) => void;
  /** Another process has the run from now on. */
  readonly leave: (id: string) => void;
  /** Hears of the calls in the runs. */
  readonly trace: Tracer;
} & Pick<Writer, 'settled'>;

export type RecorderOptions = {
  /** Changes every text that is kept. Without it, no content is. */
  readonly clean: Clean | undefined;
} & WriterOptions;

function owner(kind: WorkKind, input: unknown): Pick<PastRun, 'user' | 'thread'> {
  if (kind !== 'agent' || typeof input !== 'object' || input === null) {
    return {};
  }
  const { user, thread }: { readonly user?: unknown; readonly thread?: unknown } = input;
  return {
    ...(typeof user === 'string' && { user: plain(user) }),
    ...(typeof thread === 'string' && { thread: plain(thread) }),
  };
}

function labels(tags: Tags): Tags {
  return Object.fromEntries(Object.entries(tags).map(([key, value]) => [plain(key), plain(value)]));
}

export function createRecorder({ clean, ...opts }: RecorderOptions): Recorder {
  const out = createWriter(opts);
  const keep = filter(clean);
  // The runs that are known to be active here, which need no second note.
  const running = new Set<string>();
  const res: Recorder = {
    tell: ({ id, name, kind, status, time = Date.now(), tags, error, ...content }) => {
      if (status === 'running' && running.has(id)) {
        return;
      }
      running[status === 'running' ? 'add' : 'delete'](id);
      out.run({
        id,
        name,
        kind,
        status,
        began: time,
        time,
        ...owner(kind, content.input),
        ...(tags && { tags: labels(tags) }),
        ...(error !== undefined && { error: keep.error(error) }),
        ...keep.content({
          ...content,
          data: brief(kind, content.data),
        }),
      });
    },
    leave: (id) => {
      running.delete(id);
    },
    settled: out.settled,
    trace: createSteps(out, keep),
  };
  return res;
}
