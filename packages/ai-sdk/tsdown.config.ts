import { defineConfig } from 'tsdown';
import type { UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  entry: 'src/index.ts',
  platform: 'neutral',
  target: 'esnext',
  minify: true,
  shims: true,
  sourcemap: true,
  dts: true,
  // Writes `exports` in package.json from the entries above.
  exports: true,
});

export default config;
