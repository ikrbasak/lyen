import { defineConfig } from 'vitest/config';
import type { ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Threads, processes and servers are slow while other packages are tested too.
    testTimeout: 20_000,
    typecheck: {
      checker: 'tsrs',
      include: ['test/**/*.test-d.ts'],
    },
  },
});

export default config;
