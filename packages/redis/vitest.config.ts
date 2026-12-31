import { defineConfig } from 'vitest/config';
import type { ViteUserConfig } from 'vitest/config';

const config: ViteUserConfig = defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Processes, disks and servers are slow while other packages are tested too.
    testTimeout: 20_000,
    globalSetup: 'test/setup.ts',
    typecheck: {
      checker: 'tsrs',
      include: ['test/**/*.test-d.ts'],
    },
  },
});

export default config;
