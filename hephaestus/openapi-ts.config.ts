import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Hephaestus's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/hephaestus.openapi.yaml',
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
  // Proxenos's API: repository tokens for tasks (docs/git.md).
  {
    input: 'node_modules/@aether-os/contracts/proxenos.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/proxenos/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Loculus's API: files a task produces (docs/files.md).
  {
    input: 'node_modules/@aether-os/contracts/loculus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/loculus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Seshat's API: the agents' knowledge tools (docs/knowledge.md).
  {
    input: 'node_modules/@aether-os/contracts/seshat.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/seshat/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Episteme's API: the organization's vocabulary (concepts) for the
  // agents' define_term and related_concepts tools, with the task's token.
  {
    input: 'node_modules/@aether-os/contracts/episteme.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/episteme/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Synaxis's API: the agents' meeting tools (a meeting and its
  // transcripts, docs/synaxis.md), with the task's token.
  {
    input: 'node_modules/@aether-os/contracts/synaxis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/synaxis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Pylon's API: budgets, task trees' budgets and usage (docs/pylon.md).
  {
    input: 'node_modules/@aether-os/contracts/pylon.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/pylon/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Kriterion's API: evaluators pinned on tasks, judgements for `judge`
  // checks (kriterion/CLAUDE.md).
  {
    input: 'node_modules/@aether-os/contracts/kriterion.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/kriterion/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Archeion's API: scaffolds checked when a task is created, with
  // Hephaestus's own token, and rendered into the task's project when it
  // runs, with the task's (docs/archeion.md, Scaffolds on tasks).
  {
    input: 'node_modules/@aether-os/contracts/archeion.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/archeion/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
