import type { Vitals } from '#src/health';
import type {
  AnswerOptions,
  More,
  NewRunOptions,
  QueueOptions,
  Restart,
  ResultOptions,
  Steps,
  Trigger,
  WorkOptions,
} from '#src/options';
import type { Finished } from '#src/run/finish';
import type { Control } from '#src/run/track';
import type { Topic } from '#src/run/topic';
import type {
  Heard,
  Line,
  ListenOptions,
  Said,
  SayOptions,
  Talkers,
  Talking,
} from '#src/talk/types';
import type { In, Out, Schema } from '#src/tool/schema';
import type { Data, Own, Tools } from '#src/tool/tools';
import type { Crons } from '#src/worker/plan';
import type { Peeking } from '#src/worker/peek';
import type { Worker } from '#src/worker/worker';
import type { Stream } from '#src/run/stream';

/**
 * A set of tools with the dependencies filled in. Returned by the `start`
 * function of a kit.
 *
 * @example
 * ```ts
 * const app = start({ tools: { user }, deps: { db }, log });
 * const data = await app.run("user", { id: "1" });
 * ```
 */
export type App<TTools extends Tools<never>, TContext = Record<never, never>> = {
  /**
   * Runs the tool registered under `name`. Validates `input` first, then passes
   * the tool only the dependencies it declared. Rejects with a
   * {@link ValidationError} if `input` is invalid, with {@link SuspendedError} if
   * the run pauses, or with whatever the tool throws.
   *
   * @example
   * ```ts
   * const data = await app.run("user", { id: "1" });
   * ```
   */
  run: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, NewRunOptions>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Runs a tool and reports what happens on the way. Fails like `run`, through
   * the stream's `result`.
   *
   * @example
   * ```ts
   * for await (const text of app.stream("chat", "Hi").text()) console.log(text);
   * ```
   */
  stream: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, NewRunOptions>
  ) => Stream<Data<TTools[TName]>>;
  /**
   * Continues a paused run with an answer. Rejects with a {@link NotFoundError}
   * if there is no such run of that tool, and with a {@link ValidationError} if
   * the answer is invalid; the run then stays paused.
   * It does not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * const data = await app.resume("refund", id, true);
   * ```
   */
  resume: <TName extends keyof TTools>(
    name: TName,
    id: string,
    answer: unknown,
    ...more: More<Own<TContext, TTools[TName]>>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Goes on with a run that was stopped, failed, reached a limit or was cut off by a crash, from
   * its last saved progress. Finished model calls, tool calls and steps are not repeated; a tool
   * call that was cut off is. Rejects with a {@link NotFoundError} if nothing was saved. It does
   * not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * for (const { id, name, status } of await app.runs()) {
   *   if (name === "chat" && status === "running") await app.continue(name, id);
   * }
   * ```
   */
  continue: <TName extends keyof TTools>(
    name: TName,
    id: string,
    ...more: More<Own<TContext, TTools[TName]>>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Goes back to a step of a workflow, or a node of a graph, and does it and all that follows
   * again. Works on a run that is still saved: one that failed, was stopped or is paused. The names
   * are in `steps`. Rejects if the run has not reached the step. It does not check who asks: make
   * sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * await app.restart("onboard", id, { from: "mail" });
   * ```
   */
  restart: <TName extends keyof TTools>(
    name: TName,
    id: string,
    ...more: Restart<Own<TContext, TTools[TName]>, Steps<TTools[TName]>>
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Leaves a run to a worker, and resolves to its id once it is saved. The
   * worker can be in any process that shares the `store`. The input and context
   * are saved, so they must be plain data. Rejects with a
   * {@link ValidationError} if `input` is invalid.
   *
   * @example
   * ```ts
   * const id = await app.queue("report", { month: 5 }, { delay: 60_000 });
   * ```
   */
  queue: <TName extends keyof TTools>(
    name: TName,
    input: In<TTools[TName]['input']>,
    ...more: More<Own<TContext, TTools[TName]>, QueueOptions>
  ) => Promise<string>;
  /**
   * Waits for a queued run, and resolves to what it returned, as plain data. Rejects with a
   * {@link FailedError} when no try is left, with a {@link SuspendedError} when a person must answer
   * first, with a {@link StoppedError} if it was stopped, and with a {@link NotFoundError} if there
   * is no such run of that tool or its result is no longer kept. It does not check who asks: make
   * sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * const id = await app.queue("report", { month: 5 });
   * const report = await app.result("report", id, { signal: AbortSignal.timeout(60_000) });
   * ```
   */
  result: <TName extends keyof TTools>(
    name: TName,
    id: string,
    opts?: ResultOptions,
  ) => Promise<Data<TTools[TName]>>;
  /**
   * Joins a run, wherever it is active: started with `run` or `stream`, or left
   * to a worker. First come the events it has had since it last started, with
   * each text in one piece, and then the new ones. For a queued run it stays
   * through waits and new tries. Needs `events` to reach other processes.
   * `result` fails like that of `app.result`. Ending it does not end the run.
   * It does not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * // After a reload of the page, with the id from before.
   * for await (const text of app.follow("chat", id).text()) console.log(text);
   * ```
   */
  follow: <TName extends keyof TTools>(
    name: TName,
    id: string,
    opts?: ResultOptions,
  ) => Stream<Data<TTools[TName]>>;
  /**
   * Answers a queued run that waits for a person, and leaves it to a worker. An
   * answer that turns out to be invalid is logged, and the run waits for another.
   * Rejects with a {@link NotFoundError} if no queued run with this id waits, or
   * if it has paused again since `time`.
   * It does not check who asks: make sure that the run belongs to the caller.
   *
   * @example
   * ```ts
   * await app.answer(id, true);
   * ```
   */
  answer: (id: string, value: unknown, opts?: AnswerOptions) => Promise<void>;
  /**
   * Says something in a conversation. If no run is active in it, a worker starts one; if there is
   * one, `busy` decides whether that reads the message, is interrupted, or is waited for. So there
   * is never more than one run of `say` at a time in a conversation, also across processes.
   * Resolves once the message is saved. From then on it is not lost, and handled once.
   *
   * Needs an agent with a `memory`, and a worker. Rejects with a {@link NotFoundError} if the
   * conversation belongs to another `user`. It believes the `user` and the `context` that it gets,
   * so take them from your own session, never from the request.
   *
   * @example
   * ```ts
   * const { run } = await app.say("chat", { prompt: "Hi", thread: "t1", user: "ada" }, { id: "msg-7" });
   * ```
   */
  say: <TName extends Talkers<TTools>>(
    name: TName,
    line: Line,
    ...more: More<Own<TContext, TTools[TName]>, SayOptions>
  ) => Promise<Said>;
  /**
   * Follows a conversation over all of its runs, in any process. First come the last turns, then
   * what the active run has done so far, and then all that happens, until `signal` aborts or the
   * loop is left. So a page that was reloaded just listens again. After a crash or a lost
   * connection, a part of an answer can come again, as a whole message.
   *
   * Pieces of text from other processes need `events`; without them, whole messages come about a
   * second later. Reading rejects with a {@link NotFoundError} if the conversation belongs to
   * another `user`. Errors are meant for you: do not send them on to people as they are.
   *
   * @example
   * ```ts
   * for await (const heard of app.listen("chat", { thread: "t1", user: "ada" })) {
   *   if (heard.type === "message") show(heard.message);
   *   if (heard.type === "text") write(heard.text);
   *   if (heard.type === "paused") ask(heard.run, heard.question);
   * }
   * ```
   */
  listen: (name: Talkers<TTools>, talking: Talking, opts?: ListenOptions) => AsyncIterable<Heard>;
  /**
   * Sends an event, which a worker hands to triggers and to runs that wait for
   * it. Resolves to the id of the event once it is saved. Rejects with a
   * {@link ValidationError} if `data` is invalid.
   *
   * @example
   * ```ts
   * await app.send(paid, { order: "7", total: 20 });
   * ```
   */
  send: <TSchema extends Schema>(topic: Topic<TSchema>, data: In<TSchema>) => Promise<string>;
  /**
   * Queues a run for each event of a topic. Every process that starts a worker
   * must have the same triggers, so call it before `work`. Throws if two
   * triggers have the same id. A trigger that throws, or gives an invalid
   * input, is logged and skipped.
   *
   * @example
   * ```ts
   * app.on(paid, {
   *   id: "receipt",
   *   name: "Receipt",
   *   description: "Mails a receipt for every order",
   *   run: "mail",
   *   input: ({ order }) => ({ order }),
   * });
   * ```
   */
  on: <TSchema extends Schema, TName extends keyof TTools>(
    topic: Topic<TSchema>,
    trigger: Trigger<TTools, TContext, TName, Out<TSchema>>,
  ) => void;
  /**
   * Calls a function with each run of a tool that this process finishes,
   * however it was started. Runs that fail and calls inside other runs are left
   * out. The run does not wait for it, and if it fails, that is logged. Returns
   * a function that stops it.
   *
   * @example
   * ```ts
   * const stop = app.watch("chat", ({ id, data }) => usage.add(id, data.usage));
   * ```
   */
  watch: <TName extends keyof TTools>(
    name: TName,
    hear: (run: Finished<In<TTools[TName]['input']>, Data<TTools[TName]>>) => unknown,
  ) => () => void;
  /**
   * Schedules that change while the app runs, for example one for each user.
   *
   * @example
   * ```ts
   * await app.crons.pause("daily");
   * ```
   */
  crons: Crons<TTools, TContext>;
  /**
   * Starts a worker that takes queued runs. A run that sleeps holds no process,
   * and one whose process is gone goes on in another worker from its last saved
   * progress. A tool call that was cut off runs again.
   *
   * @example
   * ```ts
   * const worker = app.work({ limit: 20, limits: { report: 2 } });
   * ```
   */
  work: (opts?: WorkOptions<TTools, TContext>) => Worker;
} & Control &
  Peeking<TTools> &
  Vitals;
