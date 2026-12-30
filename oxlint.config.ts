import { defineConfig } from "oxlint";

export default defineConfig({
  plugins: ["typescript", "unicorn", "oxc", "import", "vitest"],
  options: { typeAware: true },
  categories: { correctness: "error", suspicious: "error" },
  rules: {
    "typescript/no-explicit-any": "error",
    "no-restricted-imports": [
      "error",
      {
        patterns: [{ regex: "^\\.{1,2}/", message: "Use an absolute import, such as #src/tool." }],
      },
    ],
    "vitest/require-top-level-describe": ["error", { maxNumberOfTopLevelDescribes: 1 }],
  },
});
