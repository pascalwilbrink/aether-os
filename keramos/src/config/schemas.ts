import { z } from 'zod';
import { OUTPUT_FORMATS } from '../output.js';
import { SERVICES } from '../services.js';

/** An organization or project: a slug or an ID (Polis resolves either). */
export const zReference = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]{0,62}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    {
      message: 'expected a slug (letters, digits and dashes) or a UUID',
    },
  );

/** The platform's domain: each service at `https://<host>.<domain>`. No scheme, no path. */
export const zDomain = z
  .string()
  .regex(
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i,
    {
      message:
        'expected a domain such as aether.example.com (no https://, no path)',
    },
  );

export const zServiceUrl = z.url({
  protocol: /^https?$/,
  message: 'expected an http(s) URL',
});

export const zOutputFormat = z.enum(OUTPUT_FORMATS as [string, ...string[]]);

const serviceNames = SERVICES.map((service) => service.name) as [
  string,
  ...string[],
];

export const zProfile = z.strictObject({
  /** Absent: the local development platform (every service on localhost, its own port). */
  domain: zDomain.optional(),
  organization: zReference.optional(),
  project: zReference.optional(),
  output: zOutputFormat.optional(),
  services: z
    .partialRecord(z.enum(serviceNames), z.strictObject({ url: zServiceUrl }))
    .optional(),
});

export type Profile = z.infer<typeof zProfile>;

export const zProfileName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/, {
  message: 'expected lowercase letters, digits and dashes, at most 32',
});

/** The global file, per user. Never a credential: tokens live in the credential store. */
export const zGlobalConfig = z.strictObject({
  currentProfile: zProfileName.optional(),
  profiles: z.record(zProfileName, zProfile).optional(),
});

export type GlobalConfig = z.infer<typeof zGlobalConfig>;

/** `keramos.yaml`: committed with the workspace, so nothing personal and no credential. */
export const zWorkspaceConfig = z.strictObject({
  organization: zReference.optional(),
  project: zReference.optional(),
});

export type WorkspaceConfig = z.infer<typeof zWorkspaceConfig>;

/** The profile every installation has, even with no file: local development. */
export const LOCAL_PROFILE = 'local';
