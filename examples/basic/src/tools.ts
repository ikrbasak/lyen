import { createKit } from "@lyen/core";
import { z } from "zod";

export type Deps = {
  db: Map<string, { name: string }>;
  clock: { now(): Date };
  mail: { send(to: string): Promise<void> };
};

export const { tool, start } = createKit<Deps>();

export const user = tool({
  id: "get-user",
  input: z.object({ id: z.string() }),
  needs: ["db"],
  run: async ({ input, deps }) => deps.db.get(input.id),
});

export const greet = tool({
  id: "greet",
  input: z.object({ name: z.string().trim().nonempty() }),
  needs: ["clock"],
  run: async ({ input, deps }) => `Hello ${input.name}, it is ${deps.clock.now().toISOString()}`,
});
