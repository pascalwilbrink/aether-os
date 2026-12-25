import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the spec in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Archeion's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/archeion.openapi.yaml',
    output: {
      path: 'libs/core/src/api/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Polis's API: a typed HTTP client, used behind PolisClient (libs/tenancy:
  // refusing writes in a suspended organization).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Loculus's API: a typed HTTP client for the organization's own files,
  // where packages are kept (libs/packages, LoculusPackageStore).
  {
    input: 'node_modules/@aether-os/contracts/loculus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/loculus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
