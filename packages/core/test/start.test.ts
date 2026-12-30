import { describe, expect, test } from "vitest";
import { z } from "zod";
import { createKit } from "#src/index";

type Deps = { db: { find(id: number): string }; redis: { get(key: string): string } };

const db: Deps["db"] = { find: (id) => `user ${id}` };
const redis: Deps["redis"] = { get: (key) => `value ${key}` };
const { tool, start } = createKit<Deps>();

const user = tool({
  id: "get-user",
  input: z.object({ id: z.string().transform(Number) }),
  needs: ["db"],
  run: async ({ input, deps }) => ({ name: deps.db.find(input.id), deps }),
});
const cache = tool({
  id: "get-cache",
  input: z.string(),
  needs: ["redis"],
  run: async ({ input, deps }) => ({ value: deps.redis.get(input), deps }),
});

describe("start", () => {
  test("runs a tool by key with parsed input", async () => {
    const app = start({ tools: { user }, deps: { db } });

    await expect(app.run("user", { id: "7" })).resolves.toMatchObject({ name: "user 7" });
  });

  test("passes only the declared deps", async () => {
    const app = start({ tools: { user, cache }, deps: { db, redis } });

    await expect(app.run("user", { id: "7" })).resolves.toStrictEqual({
      name: "user 7",
      deps: { db },
    });
    await expect(app.run("cache", "a")).resolves.toStrictEqual({
      value: "value a",
      deps: { redis },
    });
  });

  test("rejects with the error a tool throws", async () => {
    const fail = tool({
      id: "fail",
      input: z.string(),
      needs: [],
      run: async () => {
        throw new Error("boom");
      },
    });

    await expect(start({ tools: { fail }, deps: {} }).run("fail", "a")).rejects.toThrow("boom");
  });

  test("rejects an unknown key", async () => {
    const app = start({ tools: { user }, deps: { db } });

    // @ts-expect-error nope is not registered
    await expect(app.run("nope", {})).rejects.toThrow("Unknown tool: nope");
  });
});
