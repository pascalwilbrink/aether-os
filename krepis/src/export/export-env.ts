import { z } from 'zod';

import { ClientCredentialsServiceTokens } from '../auth/service-tokens.js';
import {
  LoculusOrganizationFiles,
  type OrganizationFiles,
  UnconfiguredOrganizationFiles,
} from './organization-files.js';

/**
 * The variable an exporting service reads (docs/export.md): Loculus, where
 * its part is kept. Without it, its part fails `files-not-configured`.
 */
export const zExportEnv = z.object({
  /** Loculus's API: the organization's files an export's parts are kept in. */
  LOCULUS_URL: z.url({ protocol: /^https?$/ }).optional(),
});

/** What `organizationFilesFromEnv` reads, by name. */
type ExportEnvName =
  | 'LOCULUS_URL'
  | 'PISTIS_ISSUER'
  | 'PISTIS_CLIENT_ID'
  | 'PISTIS_CLIENT_SECRET';

/**
 * The service's `OrganizationFiles`: Loculus with its own token from
 * Pistis (`files:manage`, its client `PISTIS_CLIENT_ID`), or none without
 * `LOCULUS_URL` and a client secret. `get` reads a variable, e.g.
 * `(name) => config.get(name)`.
 */
export function organizationFilesFromEnv(
  get: (name: ExportEnvName) => string | undefined,
): OrganizationFiles {
  const baseUrl = get('LOCULUS_URL');
  const issuer = get('PISTIS_ISSUER');
  const clientId = get('PISTIS_CLIENT_ID');
  const clientSecret = get('PISTIS_CLIENT_SECRET');
  if (!baseUrl || !issuer || !clientId || !clientSecret) {
    return new UnconfiguredOrganizationFiles();
  }
  return new LoculusOrganizationFiles(
    baseUrl,
    new ClientCredentialsServiceTokens({
      issuer,
      clientId,
      clientSecret,
      scope: 'files:manage',
    }),
  );
}
