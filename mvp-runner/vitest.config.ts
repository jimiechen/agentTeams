import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/helpers/setup.ts'],

    include: [
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.int.test.ts',
    ],

    coverage: {
      reporter: ['text', 'html', 'json'],
      include: ['src/**/*.ts'],
      exclude: ['src/index.ts', 'src/**/*.d.ts'],
    },

    testTimeout: 10000,
  },
});
