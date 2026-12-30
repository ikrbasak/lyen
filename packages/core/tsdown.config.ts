import { defineConfig } from "tsdown";

export default defineConfig({
  entry: "src/index.ts",
  platform: "neutral",
  target: "esnext",
  tsconfig: "tsconfig.build.json",
  dts: true,
});
