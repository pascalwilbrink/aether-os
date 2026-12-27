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
  // Archeion's API: the provisioning plan applied, with the person's token
  // (libs/applications).
  {
    input: 'node_modules/@aether-os/contracts/archeion.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/archeion/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Agora's API: a plan's agents and their first versions, with the person's
  // token.
  {
    input: 'node_modules/@aether-os/contracts/agora.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/agora/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Pistis's API: the service account a setup task runs as, made with the
  // person's token (libs/applications).
  {
    input: 'node_modules/@aether-os/contracts/pistis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/pistis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Hephaestus's API: a plan's setup task, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/hephaestus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/hephaestus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Ergon's API: a plan's work templates, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/ergon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/ergon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Themis's API: a plan's policy sets, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/themis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/themis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Episteme's API: a plan's knowledge resources, with the person's token.
  {
    input: 'node_modules/@aether-os/contracts/episteme.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/episteme/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Proxenos's API: the repository linked to a plan's project, with the
  // person's token.
  {
    input: 'node_modules/@aether-os/contracts/proxenos.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/proxenos/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
