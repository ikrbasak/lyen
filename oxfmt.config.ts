import { defineConfig } from "oxfmt";

export default defineConfig({
  ignorePatterns: [
    ".agents/skills",
    ".claude/skills",
    "skills-lock.json",
    "pnpm-lock.yaml",
    ".config/mise/mise.lock",
  ],
});
