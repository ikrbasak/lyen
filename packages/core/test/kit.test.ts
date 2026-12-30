import { expect, test } from "vitest";
import { createKit } from "../src/index.js";

test("creates a kit", () => {
  expect(createKit()).toEqual({});
});
