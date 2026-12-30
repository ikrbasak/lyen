import * as v from "valibot";
import { describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { createKit, ValidationError } from "#src/index";

type Deps = { db: { find(id: number): string } };

const { tool, start } = createKit<Deps>();

describe("validation", () => {
  describe.each([
    { name: "zod", input: z.object({ id: z.string().transform(Number) }) },
    { name: "valibot", input: v.object({ id: v.pipe(v.string(), v.transform(Number)) }) },
  ])("with $name", ({ input }) => {
    const find = vi.fn<Deps["db"]["find"]>((id) => `user ${id}`);
    const user = tool({
      id: "get-user",
      input,
      needs: ["db"],
      run: async (ctx) => ctx.deps.db.find(ctx.input.id),
    });
    const app = start({ tools: { user }, deps: { db: { find } } });

    test("passes parsed input to run", async () => {
      await expect(app.run("user", { id: "7" })).resolves.toBe("user 7");
    });

    test("throws the typed error and does not call run", async () => {
      find.mockClear();
      // @ts-expect-error id must be a string
      const err: unknown = await app.run("user", { id: 7 }).catch((error: unknown) => error);

      expect(err).toBeInstanceOf(ValidationError);
      expect(err).toMatchObject({
        name: "ValidationError",
        tool: "get-user",
        issues: [{ message: expect.any(String), path: expect.any(Array) }],
      });
      expect(find).not.toHaveBeenCalled();
    });
  });

  test("the message names the tool and each issue", () => {
    const err = new ValidationError("get-user", [{ message: "Required" }, { message: "Too long" }]);

    expect(err.message).toBe('Invalid input for tool "get-user": Required; Too long');
  });
});
