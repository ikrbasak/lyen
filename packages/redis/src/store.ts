import type { Entry, Store } from '@lyen/core';
import type { Send } from '#src/client';
import { read, write } from '#src/json';

// Values are in a hash, and a sorted set keeps the order of their keys. Scripts
// change both in one step.
const scripts = {
  set: `
    redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
    redis.call('ZADD', KEYS[2], 0, ARGV[1])
  `,
  add: `
    if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 0 then return 0 end
    redis.call('ZADD', KEYS[2], 0, ARGV[1])
    return 1
  `,
  delete: `
    redis.call('HDEL', KEYS[1], ARGV[1])
    redis.call('ZREM', KEYS[2], ARGV[1])
  `,
  // Lua cannot pass many thousand arguments at once, so this works in parts.
  clear: `
    local range = { '[' .. ARGV[1], '(' .. ARGV[1] .. '\\255' }
    local keys = redis.call('ZRANGE', KEYS[2], range[1], range[2], 'BYLEX')
    for at = 1, #keys, 1000 do
      redis.call('HDEL', KEYS[1], unpack(keys, at, math.min(at + 999, #keys)))
    end
    redis.call('ZREMRANGEBYLEX', KEYS[2], range[1], range[2])
  `,
  // No byte of a text is 255, so the end of the range is after every key with the prefix.
  list: `
    local range = { ARGV[1], '(' .. ARGV[2] .. '\\255' }
    local args = { 'ZRANGE', KEYS[2], range[1], range[2], 'BYLEX' }
    if ARGV[3] == 'last' then
      args = { 'ZRANGE', KEYS[2], range[2], range[1], 'BYLEX', 'REV' }
    end
    for _, arg in ipairs({ 'LIMIT', '0', ARGV[4] }) do args[#args + 1] = arg end
    local keys = redis.call(unpack(args))
    local values = {}
    for at = 1, #keys, 1000 do
      local part = redis.call('HMGET', KEYS[1], unpack(keys, at, math.min(at + 999, #keys)))
      for _, value in ipairs(part) do values[#values + 1] = value end
    end
    return { keys, values }
  `,
} as const;

// Redis compares bytes, so this does too.
function isbefore(left: string, right: string): boolean {
  return Buffer.compare(Buffer.from(left), Buffer.from(right)) < 0;
}

function entries(reply: unknown): readonly Entry[] {
  const parts: readonly unknown[] = Array.isArray(reply) ? reply : [];
  const [keys, values] = parts;
  if (!Array.isArray(keys) || !Array.isArray(values)) {
    return [];
  }
  return keys.map((key, at) => ({ key: String(key), value: read(values[at]) }));
}

export function store(send: Send, prefix: string): Store {
  // The braces keep both on one server of a cluster.
  const keys = [`{${prefix}}:store`, `{${prefix}}:keys`] as const;
  async function run(name: keyof typeof scripts, ...args: (string | number)[]): Promise<unknown> {
    return send('EVAL', scripts[name], keys.length, ...keys, ...args);
  }
  const res: Store = {
    get: async (key) => read(await send('HGET', keys[0], key)),
    set: async (key, value) => {
      await run('set', key, write(value));
    },
    add: async (key, value) => (await run('add', key, write(value))) === 1,
    delete: async (key) => {
      await run('delete', key);
    },
    clear: async (start) => {
      await run('clear', start);
    },
    list: async (start, { after = '', first, last } = {}) => {
      const from = isbefore(after, start) ? `[${start}` : `(${after}`;
      const end = last === undefined ? 'first' : 'last';
      const list = entries(await run('list', from, start, end, last ?? first ?? -1));
      return last === undefined ? list : list.toReversed().slice(0, first);
    },
  };
  return res;
}
