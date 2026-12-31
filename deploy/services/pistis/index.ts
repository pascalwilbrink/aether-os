// Written by `faber generate pistis` (faber/CLAUDE.md) from every faber.yaml:
// don't edit it here. Change the descriptor or Faber's components, then
// run it again; `faber check` fails while it's out of date.
import { deployService } from '@aether-os/faber/components';

export const { url } = await deployService({
  service: 'pistis',
  uses: [
    'ERASURE_LEDGER_ACCESS_KEY_ID',
    'ERASURE_LEDGER_BUCKET',
    'ERASURE_LEDGER_ENDPOINT',
    'ERASURE_LEDGER_PREFIX',
    'ERASURE_LEDGER_REGION',
    'ERASURE_LEDGER_SECRET_ACCESS_KEY',
    'PISTIS_CLIENTS',
    'PISTIS_ISSUER',
  ],
  // PISTIS_CLIENTS: every descriptor's pistisClient (mobile apps' too), the platform OPA's and Keramos's.
  pistisClients: [
    {
      id: 'aether-android',
      kind: 'native',
      route: {
        host: 'app',
        path: '/',
      },
    },
    {
      id: 'agora',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/agora',
    },
    {
      id: 'archeion',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/archeion',
    },
    {
      id: 'atlas',
      kind: 'app',
      route: {
        host: 'admin',
        path: '/',
      },
    },
    {
      id: 'echo',
      kind: 'service',
      permissions: ['platform:manage'],
      secretPath: 'platform/pistis-clients/echo',
    },
    {
      id: 'episteme',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/episteme',
    },
    {
      id: 'ergon',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/ergon',
    },
    {
      id: 'hephaestus',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      tokenExchange: ['task-token', 'session-token'],
      secretPath: 'platform/pistis-clients/hephaestus',
    },
    {
      id: 'initium',
      kind: 'service',
      permissions: ['files:manage'],
      secretPath: 'platform/pistis-clients/initium',
    },
    {
      id: 'iris',
      kind: 'app',
      route: {
        host: 'app',
        path: '/',
      },
    },
    {
      id: 'kairos',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      tokenExchange: ['automation-token'],
      secretPath: 'platform/pistis-clients/kairos',
    },
    {
      id: 'keramos',
      kind: 'loopback',
    },
    {
      id: 'kerykes',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/kerykes',
    },
    {
      id: 'kriterion',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/kriterion',
    },
    {
      id: 'loculus',
      kind: 'service',
      permissions: ['platform:read'],
      secretPath: 'platform/pistis-clients/loculus',
    },
    {
      id: 'mnemon',
      kind: 'service',
      permissions: ['files:manage'],
      secretPath: 'platform/pistis-clients/mnemon',
    },
    {
      id: 'opa',
      kind: 'service',
      permissions: ['platform:read'],
      secretPath: 'platform/pistis-clients/opa',
    },
    {
      id: 'polis',
      kind: 'service',
      permissions: ['files:manage'],
      secretPath: 'platform/pistis-clients/polis',
    },
    {
      id: 'proxenos',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/proxenos',
    },
    {
      id: 'pylon',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/pylon',
    },
    {
      id: 'seshat',
      kind: 'service',
      permissions: ['platform:read', 'model:invoke', 'files:manage'],
      secretPath: 'platform/pistis-clients/seshat',
    },
    {
      id: 'synaxis',
      kind: 'service',
      permissions: ['platform:read', 'platform:manage', 'files:manage'],
      secretPath: 'platform/pistis-clients/synaxis',
    },
    {
      id: 'themis',
      kind: 'service',
      permissions: ['platform:read', 'files:manage'],
      secretPath: 'platform/pistis-clients/themis',
    },
  ],
});
