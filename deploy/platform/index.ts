// Written by `faber generate` (faber/CLAUDE.md) from every faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployPlatform } from '@aether-os/faber/components';

export const { platform } = deployPlatform({
  target: 'docker',
  pistisHost: 'auth',
  databases: [
    'agora',
    'archeion',
    'episteme',
    'ergon',
    'hephaestus',
    'initium',
    'kairos',
    'kerykes',
    'kriterion',
    'loculus',
    'mnemon',
    'pistis',
    'polis',
    'proxenos',
    'pylon',
    'seshat',
    'synaxis',
    'themis',
  ],
  themisPort: 3016,
  storage: {
    host: 'files',
    bucket: 'loculus',
    accessKeyId: 'loculus',
    secretPath: 'platform/services/loculus/s3-secret-access-key',
  },
  rooms: {
    host: 'rooms',
    apiKey: 'synaxis',
    secretPath: 'platform/livekit/api-secret',
    webhook: {
      service: 'synaxis',
      port: 3021,
      path: '/v1/livekit/webhook',
    },
  },
});
