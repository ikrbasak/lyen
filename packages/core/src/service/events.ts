/**
 * Carries messages between the processes of an app. Messages are plain data,
 * and only reach those who are subscribed at that moment.
 *
 * @example
 * ```ts
 * const app = start({ agents: { chat }, events: createEvents(), log });
 * ```
 */
export type Events = {
  /** Sends a message to everyone subscribed to the topic. */
  publish(topic: string, data: unknown): Promise<void>;
  /** Calls `fn` for each message. Resolves once subscribed, to a function that ends it. */
  subscribe(topic: string, fn: (data: unknown) => void): Promise<() => Promise<void>>;
};

/**
 * Creates events that stay in this process. Use it for tests, or for several
 * apps in one process.
 *
 * @returns Events without subscribers.
 *
 * @example
 * ```ts
 * const events = createEvents();
 * const close = await events.subscribe("greeting", (data) => console.log(data));
 * await events.publish("greeting", "hello");
 * await close();
 * ```
 */
export function createEvents(): Events {
  const topics = new Map<string, Set<{ readonly fn: (data: unknown) => void }>>();
  const events: Events = {
    publish: async (topic, data) => {
      for (const { fn } of topics.get(topic) ?? []) {
        const copy: unknown = structuredClone(data);
        queueMicrotask(() => {
          fn(copy);
        });
      }
    },
    subscribe: async (topic, fn) => {
      const all = topics.get(topic) ?? new Set();
      // Wrapped, so that the same function can subscribe twice.
      const self = { fn };
      all.add(self);
      topics.set(topic, all);
      return async () => {
        all.delete(self);
        if (all.size === 0 && topics.get(topic) === all) {
          topics.delete(topic);
        }
      };
    },
  };
  return events;
}
