import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Kairos's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/kairos.openapi.yaml',
    output: {
      path: 'libs/core/src/api/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Polis's API: a typed HTTP client, used behind PolisClient.
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Ergon's API: a typed HTTP client, used behind ErgonClient (the work an
  // `ergon.work-assigned` automation starts an agent on).
  {
    input: 'node_modules/@aether-os/contracts/ergon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/ergon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Pistis's API: a typed HTTP client, used behind AutomationAccounts
  // (an automation's own service account, made with the caller's token).
  {
    input: 'node_modules/@aether-os/contracts/pistis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/pistis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
