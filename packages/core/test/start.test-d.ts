import { describe, expectTypeOf, test } from "vitest";
import { z } from "zod";
import { createKit } from "#src/index";

type Db = { find(id: string): Promise<{ name: string }> };
type Redis = { get(key: string): Promise<string | null> };
type Mail = { send(to: string): Promise<void> };
type Deps = { db: Db; redis: Redis; mail: Mail };

declare const db: Db;
declare const redis: Redis;
declare const mail: Mail;

const { tool, start } = createKit<Deps>();

const user = tool({
  id: "get-user",
  input: z.object({ id: z.string().transform(Number) }),
  needs: ["db"],
  run: async ({ deps }) => deps.db.find("1"),
});
const cache = tool({
  id: "get-cache",
  input: z.object({ key: z.string() }),
  needs: ["redis"],
  run: async ({ input, deps }) => deps.redis.get(input.key),
});
const echo = tool({
  id: "echo",
  input: z.string(),
  needs: [],
  run: async ({ input }) => input,
});

describe("start types", () => {
  test("start passes with exactly the union of needs", () => {
    const app = start({ tools: { user, cache, echo }, deps: { db, redis } });

    expectTypeOf(app.run).toBeFunction();
  });

  test("start fails when a needed dep is missing", () => {
    // @ts-expect-error cache needs redis
    const app = start({ tools: { user, cache }, deps: { db } });

    expectTypeOf(app.run).toBeFunction();
  });

  test("start fails when a dep has the wrong type", () => {
    // @ts-expect-error redis is not a Db
    const app = start({ tools: { user }, deps: { db: redis } });

    expectTypeOf(app.run).toBeFunction();
  });

  test("start fails when an unneeded dep is passed", () => {
    // @ts-expect-error no tool needs mail
    const app = start({ tools: { user }, deps: { db, mail } });

    expectTypeOf(app.run).toBeFunction();
  });

  test("tools without needs take empty deps", () => {
    const app = start({ tools: { echo }, deps: {} });

    expectTypeOf(app.run).toBeFunction();
  });

  test("a tool from a kit with other deps fails", () => {
    const other = createKit<{ queue: Mail }>().tool({
      id: "push",
      input: z.string(),
      needs: ["queue"],
      run: async () => "ok",
    });
    // @ts-expect-error queue is not a key of Deps
    const app = start({ tools: { other }, deps: {} });

    expectTypeOf(app.run).toBeFunction();
  });

  test("run takes the schema's input type and returns the tool's data", () => {
    const app = start({ tools: { user, cache }, deps: { db, redis } });

    expectTypeOf(app.run("user", { id: "1" })).toEqualTypeOf<Promise<{ name: string }>>();
    expectTypeOf(app.run("cache", { key: "a" })).toEqualTypeOf<Promise<string | null>>();

    // @ts-expect-error id is a string before the schema transforms it
    void app.run("user", { id: 1 });
    // @ts-expect-error input of another tool
    void app.run("user", { key: "a" });
    // @ts-expect-error tools are run by key, not by id
    void app.run("get-user", { id: "1" });
  });
});
