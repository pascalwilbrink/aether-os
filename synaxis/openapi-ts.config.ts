import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (docs/engineering.md); the
// output is committed and never edited by hand. Regenerate with
// `pnpm generate:api`.
export default defineConfig([
  // Synaxis's own API: types and Zod schemas.
  {
    input: 'node_modules/@aether-os/contracts/synaxis.openapi.yaml',
    output: {
      path: 'libs/core/src/api/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', 'zod'],
  },
  // Polis's API: a typed HTTP client, used behind PolisClient (libs/tenancy).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Proxenos's API: the Recall.ai bots Synaxis sends (its own token), behind
  // MeetingBotProvider (libs/bots).
  {
    input: 'node_modules/@aether-os/contracts/proxenos.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/proxenos/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Loculus's API: recordings and transcripts as the organization's own
  // files (its own token, files:manage), behind MediaFiles (libs/media).
  {
    input: 'node_modules/@aether-os/contracts/loculus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/loculus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Hephaestus's API: meetings' sessions (its own token, platform:manage),
  // behind MeetingConversations (libs/meetings).
  {
    input: 'node_modules/@aether-os/contracts/hephaestus.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/hephaestus/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
  // Echo's API: a room's transcriber (its own token, platform:manage),
  // behind RoomTranscriber (libs/meetings).
  {
    input: 'node_modules/@aether-os/contracts/echo.openapi.yaml',
    output: {
      path: 'libs/core/src/clients/echo/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
