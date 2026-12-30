import { defineConfig } from 'tsdown';
import type { UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  entry: 'src/index.ts',
  platform: 'node',
  target: 'esnext',
  minify: true,
  shims: true,
  sourcemap: true,
  dts: true,
  exports: true,
});

export default config;
