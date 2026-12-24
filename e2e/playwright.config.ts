import { defineConfig } from '@playwright/test';

/**
 * The browser suite (`CLAUDE.md`, Browser): Atlas and Iris in Chromium
 * against a running Aether-os. One spec, its tests in order: each builds on
 * what the one before made (a person, their organization, its project).
 */
export default defineConfig({
  testDir: 'browser',
  testMatch: '*.pw.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // Next.js compiles a page on its first visit in development: generous.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  outputDir: 'test-results',
  use: {
    browserName: 'chromium',
    trace: 'off',
    screenshot: 'only-on-failure',
    navigationTimeout: 60_000,
    actionTimeout: 20_000,
  },
});
