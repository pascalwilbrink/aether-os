import { defineConfig } from 'vitest/config';

// Unit tests: every command against the program built with test
// dependencies (a temporary configuration directory, captured output).
export default defineConfig({
  test: { globals: true, root: './', include: ['src/**/*.spec.ts'] },
});
