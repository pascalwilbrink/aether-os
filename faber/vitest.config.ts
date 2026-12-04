import { defineConfig } from 'vitest/config';

// Unit tests: the command line. Later, snapshots of what Faber writes and the
// components under Pulumi's mocks (CLAUDE.md, Rules).
export default defineConfig({
  test: { globals: true, root: './', include: ['src/**/*.spec.ts'] },
});
