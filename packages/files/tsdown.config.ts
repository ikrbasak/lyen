import { defineConfig } from 'tsdown';
import type { UserConfig } from 'tsdown';

const config: UserConfig = defineConfig({
  entry: ['src/index.ts', 'src/worker.ts'],
  platform: 'node',
  target: 'esnext',
  minify: true,
  shims: true,
  sourcemap: true,
  dts: true,
  exports: { exclude: ['worker'] },
});

export default config;
