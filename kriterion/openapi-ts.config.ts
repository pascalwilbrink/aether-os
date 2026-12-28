import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the spec in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Kriterion's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/kriterion.openapi.yaml',
    output: {
      path: 'libs/core/src/api/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Polis's API: a typed HTTP client, used behind PolisClient (libs/tenancy:
  // refusing writes in a suspended organization or for an archived project).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Pylon's API: a typed HTTP client for usage (libs/evaluations: what an
  // evaluation's tasks cost).
  {
    input: 'node_modules/@aether-os/contracts/pylon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/pylon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Hephaestus's API: a typed HTTP client for tasks' briefs (libs/suites:
  // suite versions from tasks).
  {
    input: 'node_modules/@aether-os/contracts/hephaestus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/hephaestus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
