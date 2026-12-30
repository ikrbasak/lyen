import { expectTypeOf, test } from "vitest";
import { createKit } from "../src/index.js";

test("creates a kit", () => {
  expectTypeOf(createKit()).toEqualTypeOf<object>();
});
