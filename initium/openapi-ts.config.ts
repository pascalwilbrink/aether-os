import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Initium's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/initium.openapi.yaml',
    output: {
      path: 'libs/core/src/api/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Polis's API: organizations, departments, teams, projects, persons and
  // memberships, called with the person's own token (libs/onboarding).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Pylon's API: the organization's model keys, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/pylon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/pylon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Kairos's API: a new project's automation, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/kairos.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/kairos/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
