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
  // refusing writes in a suspended organization), and its Zod schemas, which
  // rendered department, team and project requests are checked against
  // (libs/rendering).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: [
      '@hey-api/typescript',
      '@hey-api/client-fetch',
      '@hey-api/sdk',
      'zod',
    ],
  },
  // Agora's API: only its Zod schemas, which rendered agent requests are
  // checked against (libs/rendering). Archeion never calls Agora.
  {
    input: 'node_modules/@aether-os/contracts/agora.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/agora/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Kairos's API: only its Zod schemas, which rendered automation requests
  // are checked against (libs/rendering). Archeion never calls Kairos.
  {
    input: 'node_modules/@aether-os/contracts/kairos.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/kairos/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Hephaestus's and Ergon's APIs: only their Zod schemas, which rendered
  // task template and work template requests are checked against
  // (libs/rendering). Archeion never calls them.
  {
    input: 'node_modules/@aether-os/contracts/hephaestus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/hephaestus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  {
    input: 'node_modules/@aether-os/contracts/ergon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/ergon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Themis's and Episteme's APIs: only their Zod schemas, which rendered
  // policy set and knowledge resource requests are checked against
  // (libs/rendering). Archeion never calls them.
  {
    input: 'node_modules/@aether-os/contracts/themis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/themis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  {
    input: 'node_modules/@aether-os/contracts/episteme.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/episteme/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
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
