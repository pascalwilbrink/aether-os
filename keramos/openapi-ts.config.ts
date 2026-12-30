import { defineConfig } from '@hey-api/openapi-ts';

// Generated from the specs in @aether-os/contracts (../docs/engineering.md):
// committed, never edited by hand. Regenerate with `pnpm generate:api`.
// One client per service Keramos calls (CLAUDE.md, Code).
const client = (service: string) => ({
  input: `node_modules/@aether-os/contracts/${service}.openapi.yaml`,
  output: {
    path: `src/clients/${service}/generated`,
    importFileExtension: '.js' as const,
    clean: true,
  },
  plugins: ['@hey-api/typescript', '@hey-api/client-fetch', '@hey-api/sdk'],
});

export default defineConfig([
  // Polis: organizations, memberships and projects (steps 4 to 6).
  client('polis'),
  // Agora: agents and their versions (step 8).
  client('agora'),
  // Hephaestus: tasks and their activity, for `agent run` (step 8).
  client('hephaestus'),
  // Seshat: the project's knowledge, searched and ingested (step 8).
  client('seshat'),
  // Loculus: signed uploads, for `knowledge ingest` (step 8).
  client('loculus'),
]);
