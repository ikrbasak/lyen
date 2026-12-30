import type { StandardSchemaV1 } from "@standard-schema/spec";
import * as v from "valibot";
import { describe, expectTypeOf, test } from "vitest";
import { ValidationError, createKit } from "#src/index";

const { tool, start } = createKit<{ db: { find(id: number): string } }>();

describe("validation types", () => {
  test("the error carries the schema issues", () => {
    expectTypeOf<ValidationError>().toExtend<Error>();
    expectTypeOf<ValidationError["issues"]>().toEqualTypeOf<readonly StandardSchemaV1.Issue[]>();
    expectTypeOf<ValidationError["tool"]>().toEqualTypeOf<string>();
  });

  test("issues must have a message", () => {
    // @ts-expect-error message is missing
    const err = new ValidationError("get-user", [{}]);

    expectTypeOf(err).toEqualTypeOf<ValidationError>();
  });

  test("a valibot schema is inferred", () => {
    const user = tool({
      id: "get-user",
      input: v.object({ id: v.pipe(v.string(), v.transform(Number)) }),
      needs: ["db"],
      run: async ({ input, deps }) => {
        expectTypeOf(input).toEqualTypeOf<{ id: number }>();

        return deps.db.find(input.id);
      },
    });
    const app = start({ tools: { user }, deps: { db: { find: String } } });

    expectTypeOf(app.run("user", { id: "1" })).toEqualTypeOf<Promise<string>>();

    // @ts-expect-error id is a string before the schema transforms it
    void app.run("user", { id: 1 });
  });
});
