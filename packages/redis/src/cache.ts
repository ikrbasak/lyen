import type { Cache } from '@lyen/core';
import type { Send } from '#src/client';
import { read, write } from '#src/json';

export function cache(send: Send, prefix: string): Cache {
  const name = (key: string): string => `${prefix}:cache:${key}`;
  const res: Cache = {
    get: async (key) => read(await send('GET', name(key))),
    set: async (key, value, ttl) => {
      // Redis takes whole milliseconds, and at least one.
      await send('SET', name(key), write(value), 'PX', Math.max(1, Math.ceil(ttl)));
    },
    delete: async (key) => {
      await send('DEL', name(key));
    },
  };
  return res;
}
