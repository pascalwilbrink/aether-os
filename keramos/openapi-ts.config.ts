import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (../docs/engineering.md):
// committed, never edited by hand. Regenerate with `pnpm generate:api`.
// One client per service Keramos calls (CLAUDE.md, Code).
export default defineConfig([
  // Polis: organizations and the person's memberships (step 4).
  {
    input: 'node_modules/@aether-os/contracts/polis.openapi.yaml',
    output: {
      path: 'src/clients/polis/generated',
      importFileExtension: '.js',
      clean: true,
    },
    plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
  },
]);
