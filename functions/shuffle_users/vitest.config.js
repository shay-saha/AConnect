import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    coverage: {
      reporter: ['text-summary', 'text', 'json-summary', 'json', 'html', 'lcov', 'cobertura'],
      include: ['src/**/*.js'],
      exclude: ['src/main.js'], // Main handler is integration-tested separately
    },
  },
});
