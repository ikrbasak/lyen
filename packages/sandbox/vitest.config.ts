import { defineConfig } from 'vitest/config';
import type { ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: 'test/setup.ts',
    testTimeout: 20_000,
    typecheck: {
      checker: 'tsrs',
      include: ['test/**/*.test-d.ts'],
    },
  },
});

export default config;
