import { z } from 'zod';

import { zErasureLedgerEnv, zExportEnv } from '@aether-os/krepis';

const json = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((value, ctx) => {
      try {
        return JSON.parse(value) as unknown;
      } catch {
        ctx.addIssue({ code: 'custom', message: 'must be JSON' });
        return z.NEVER;
      }
    })
    .pipe(schema);

/** An OAuth client of Pistis: Iris, a CLI, a service (client credentials). */
const zClient = z
  .object({
    client_id: z.string().min(1),
    client_secret: z.string().min(16).optional(),
    /**
     * `native` for a mobile app (`../docs/push.md`, Signing in; RFC 8252):
     * its redirect URIs are a claimed https URI (an App Link) or a custom
     * scheme, and it has no secret. `web` (the default) for the rest.
     */
    application_type: z.enum(['web', 'native']).optional(),
    redirect_uris: z.array(z.url()).default([]),
    post_logout_redirect_uris: z.array(z.url()).optional(),
    grant_types: z.array(
      z.enum([
        'authorization_code',
        'refresh_token',
        'client_credentials',
        'urn:ietf:params:oauth:grant-type:token-exchange',
      ]),
    ),
    /** Platform services only: what they may exchange for (`task-token`: Hephaestus). */
    token_exchange: z
      .array(z.enum(['task-token', 'session-token', 'automation-token']))
      .optional(),
    /**
     * Platform services only: the platform permissions they may ask for,
     * Krepis's `PLATFORM_PERMISSIONS` (kept here so this module stays plain
     * Zod: Faber imports it).
     */
    platform_permissions: z
      .array(
        z.enum([
          'platform:read',
          'platform:manage',
          'model:invoke',
          'files:manage',
        ]),
      )
      .optional(),
    token_endpoint_auth_method: z.enum([
      'none',
      'client_secret_basic',
      'client_secret_post',
    ]),
  })
  .loose();

/**
 * An external OpenID Connect provider people can sign in with (Entra ID,
 * Auth0, Google, Keycloak, …). `id` is the identity's `provider` in
 * `user_providers`, so it must never change once people signed in with it.
 */
export const zUpstreamProvider = z.object({
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9:._-]{0,63}$/,
      'lowercase letters, digits, ":", ".", "_" and "-"',
    )
    .refine((id) => id !== 'password', 'is reserved for passwords'),
  /** Shown on the sign-in button: "Sign in with <name>". */
  name: z.string().min(1).max(64),
  /** The issuer; its `/.well-known/openid-configuration` is discovered. */
  issuer: z.url({ protocol: /^https?$/ }),
  clientId: z.string().min(1),
  /** Absent for a public client (PKCE only). */
  clientSecret: z.string().min(1).optional(),
  scopes: z.string().default('openid email profile'),
  /**
   * Whose second factor counts after this provider (`docs/mfa.md`,
   * External providers): `provider`, its own when its ID token says it used
   * one (`amr`, or an `acr` in `mfaAcrValues`); `pistis`, the provider's
   * answer is a first factor and Pistis's own factor follows, as after a
   * password.
   */
  secondFactor: z.enum(['provider', 'pistis']).default('provider'),
  /** Sent as `acr_values`, to ask the provider for its second factor (where it honours it). */
  acrValues: z.string().min(1).optional(),
  /** `acr` values meaning the provider used a second factor. */
  mfaAcrValues: z
    .array(z.string().min(1))
    .default([
      'http://schemas.openid.net/pape/policies/2007/06/multi-factor',
      'http://schemas.openid.net/pape/policies/2007/06/multi-factor-physical',
    ]),
});
export type UpstreamProviderConfig = z.infer<typeof zUpstreamProvider>;

/** Where Iris runs locally (`IRIS_PORT` defaults to it too). */
const DEV_IRIS_ORIGINS = ['http://localhost:3010'];

/** Where Atlas, the management UI, runs locally (`ATLAS_PORT` defaults to it too). */
const DEV_ATLAS_ORIGINS = ['http://localhost:3012'];

/**
 * Keramos's client, the same in every deployment (Faber writes it too): the
 * command line listens on 127.0.0.1 with a port of its own choosing.
 */
export const KERAMOS_CLIENT = {
  client_id: 'keramos',
  application_type: 'native',
  redirect_uris: ['http://127.0.0.1/callback'],
  grant_types: ['authorization_code', 'refresh_token'],
  token_endpoint_auth_method: 'none',
};

/** Iris, Atlas, Keramos and the Android app on localhost, for development. */
const DEV_CLIENTS = [
  {
    client_id: 'iris',
    redirect_uris: DEV_IRIS_ORIGINS.map((origin) => `${origin}/auth/callback`),
    post_logout_redirect_uris: DEV_IRIS_ORIGINS.map((origin) => `${origin}/`),
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  {
    client_id: 'atlas',
    redirect_uris: DEV_ATLAS_ORIGINS.map((origin) => `${origin}/auth/callback`),
    post_logout_redirect_uris: DEV_ATLAS_ORIGINS.map((origin) => `${origin}/`),
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  // Keramos, the command line (../keramos/CLAUDE.md, Authentication): a
  // public native client (RFC 8252), redirected to a loopback address on
  // any port, which oidc-provider allows native clients.
  KERAMOS_CLIENT,
  // The Android companion app (../docs/push.md, Signing in): a native public
  // client, signing in with AppAuth in a Custom Tab. Locally its redirect is
  // the custom scheme only: an App Link needs https on a host the phone can
  // verify, which localhost isn't (a deployment's is Iris's host, Faber).
  {
    client_id: 'aether-android',
    application_type: 'native',
    redirect_uris: ['dev.aetheros.app:/oauth/callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_method: 'none',
  },
  // Hephaestus's own token (client credentials), to read from Polis.
  {
    client_id: 'hephaestus',
    client_secret: 'hephaestus-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: [
      'client_credentials',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
    // Task tokens for the service accounts tasks run as.
    token_exchange: ['task-token', 'session-token'],
  },
  // Proxenos's own token (client credentials), to read from Polis.
  {
    client_id: 'proxenos',
    client_secret: 'proxenos-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Kairos's own token (client credentials), to read from Polis; and
  // automation tokens (delegation), to read Ergon's work as an automation.
  {
    client_id: 'kairos',
    client_secret: 'kairos-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: [
      'client_credentials',
      'urn:ietf:params:oauth:grant-type:token-exchange',
    ],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
    token_exchange: ['automation-token'],
  },
  // Kerykes's own token (client credentials): memberships from Polis,
  // recipients' email addresses from Pistis.
  {
    client_id: 'kerykes',
    client_secret: 'kerykes-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Agora's own token (client credentials): organizations from Polis, and
  // Hephaestus's check of a new agent version.
  {
    client_id: 'agora',
    client_secret: 'agora-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Seshat's own token (client credentials): projects from Polis, and the
  // documents' files from Loculus.
  {
    client_id: 'seshat',
    client_secret: 'seshat-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    // model:invoke: embeddings through Pylon, charged to the project.
    platform_permissions: ['platform:read', 'model:invoke', 'files:manage'],
  },
  // Loculus's own token (client credentials): organizations and projects
  // from Polis, before an upload.
  {
    client_id: 'loculus',
    client_secret: 'loculus-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read'],
  },
  // Pylon's own token (client credentials): organizations and projects
  // from Polis.
  {
    client_id: 'pylon',
    client_secret: 'pylon-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Ergon's own token (client credentials): organizations and projects
  // from Polis.
  {
    client_id: 'ergon',
    client_secret: 'ergon-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Episteme's own token (client credentials): Polis, Loculus and Seshat.
  {
    client_id: 'episteme',
    client_secret: 'episteme-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    // files:manage: its attachments, organization files in Loculus.
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Polis's own token (client credentials): an organization's export parts,
  // organization files in Loculus (docs/export.md).
  {
    client_id: 'polis',
    client_secret: 'polis-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['files:manage'],
  },
  // Themis's own token (client credentials): organizations and projects
  // from Polis.
  {
    client_id: 'themis',
    client_secret: 'themis-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Kriterion's own token (client credentials): organizations from Polis.
  {
    client_id: 'kriterion',
    client_secret: 'kriterion-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Archeion's own token (client credentials): organizations from Polis,
  // and packages kept as the organization's own files in Loculus.
  {
    client_id: 'archeion',
    client_secret: 'archeion-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'files:manage'],
  },
  // Synaxis's own token (client credentials): organizations, projects,
  // persons, departments and teams from Polis; meeting bots through
  // Proxenos; recordings and transcripts in Loculus.
  {
    client_id: 'synaxis',
    client_secret: 'synaxis-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    // platform:manage: sending and calling back Recall.ai's bots through
    // Proxenos; files:manage: recordings and transcripts, organization
    // files in Loculus.
    platform_permissions: ['platform:read', 'platform:manage', 'files:manage'],
  },
  // Initium (client credentials, platform service): its part of an
  // organization's export kept in Loculus (docs/export.md).
  {
    client_id: 'initium',
    client_secret: 'initium-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['files:manage'],
  },
  // Mnemon (client credentials, platform service): its part of an
  // organization's export kept in Loculus (docs/export.md).
  {
    client_id: 'mnemon',
    client_secret: 'mnemon-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['files:manage'],
  },
  // Echo (client credentials, platform service): the rooms' transcriber,
  // sending what it hears to Synaxis (docs/synaxis.md, Live transcripts and
  // rooms).
  {
    client_id: 'echo',
    client_secret: 'echo-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    // platform:manage: posting a room's live segments to Synaxis.
    platform_permissions: ['platform:manage'],
  },
  // The platform's OPA (client credentials, its oauth2 credentials):
  // pulling the policy bundle from Themis.
  {
    client_id: 'opa',
    client_secret: 'opa-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read'],
  },
  // Operator tooling for local development: create users, suspend
  // organizations (README: "Creating a user").
  {
    client_id: 'operator',
    client_secret: 'operator-dev-secret',
    redirect_uris: [],
    response_types: [],
    grant_types: ['client_credentials'],
    token_endpoint_auth_method: 'client_secret_basic',
    platform_permissions: ['platform:read', 'platform:manage'],
  },
];

/** Pistis's environment, validated at startup; see `.env.example`. */
export const zEnv = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().positive().default(3003),
    /** Pistis's own Postgres database. */
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** RabbitMQ, where Pistis's events (`user.created`) go, through the outbox. */
    RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
    /** How often the relay publishes waiting events; 0 turns it off. */
    OUTBOX_RELAY_INTERVAL_MS: z.coerce.number().int().min(0).default(1000),
    /** Loculus, where its part of an organization's export is kept (docs/export.md). */
    ...zExportEnv.shape,
    /**
     * scrypt cost for new password hashes, as log2(N): 17 is OWASP's
     * recommendation (N = 131072, 128 MiB). Stored with each hash, so raising
     * it later doesn't break existing passwords.
     */
    PASSWORD_SCRYPT_COST: z.coerce.number().int().min(14).max(20).default(17),
    /** The OIDC issuer: Pistis's public URL plus `/oidc`; the `iss` of every token. */
    PISTIS_ISSUER: z.url().default('http://localhost:3003/oidc'),
    /**
     * Private signing keys, a JWKS (`{"keys":[…]}`, ES256 or RS256, each with a
     * `kid`); the first signs, all are published, so keys rotate by adding one
     * in front. Required in production; generated per start otherwise.
     */
    PISTIS_SIGNING_KEYS: json(
      z.object({ keys: z.array(z.record(z.string(), z.unknown())).min(1) }),
    ).optional(),
    /** Keys for Pistis's session cookies, comma-separated; required in production. */
    PISTIS_COOKIE_KEYS: z
      .string()
      .transform((value) =>
        value
          .split(',')
          .map((key) => key.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.string().min(32)).min(1))
      .optional(),
    /** OAuth clients as a JSON array; defaults to Iris on localhost outside production. */
    PISTIS_CLIENTS: json(z.array(zClient)).optional(),
    /**
     * Keys sealing second factors' secrets (`../docs/mfa.md`): 32 bytes
     * each, base64, comma-separated; the first seals, every one opens what
     * it sealed, so keys rotate by adding one in front. Required in
     * production; a fixed development key otherwise.
     */
    MFA_ENCRYPTION_KEYS: z
      .string()
      .transform((value) =>
        value
          .split(',')
          .map((key) => key.trim())
          .filter(Boolean),
      )
      .pipe(
        z
          .array(
            z
              .string()
              .refine(
                (key) => Buffer.from(key, 'base64').length === 32,
                'each key is 32 bytes, base64',
              ),
          )
          .min(1),
      )
      .optional(),
    /**
     * Every password sign-in needs a second factor (`../docs/mfa.md`,
     * Requiring it), whatever the organizations say; someone without one
     * sets one up when they next sign in.
     */
    PISTIS_REQUIRE_MFA: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** Access token lifetime: 5–15 minutes (docs/identity.md). */
    ACCESS_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(300)
      .max(900)
      .default(600),
    /** External OpenID Connect providers to sign in with, as a JSON array (none by default). */
    PISTIS_UPSTREAM_PROVIDERS: json(z.array(zUpstreamProvider))
      .optional()
      .transform((providers) => providers ?? [])
      .refine(
        (providers) =>
          new Set(providers.map((provider) => provider.id)).size ===
          providers.length,
        'provider ids must be unique',
      ),
    /**
     * The root account (CLAUDE.md, Root account): one login, outside the
     * users, for setting up a new deployment before anyone has an account.
     * `true` creates it from `ROOT_ACCOUNT_LOGIN` and `ROOT_ACCOUNT_PASSWORD`
     * (or updates it when they changed, enabling it again); `false` keeps it
     * disabled whatever people did. People disable it on `/setup` once
     * they have their own account.
     */
    ROOT_ACCOUNT_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** The root account's login (`root`). */
    ROOT_ACCOUNT_LOGIN: z
      .string()
      .regex(/^[a-z0-9][a-z0-9._@-]{0,63}$/, 'lowercase, at most 64 characters')
      .default('root'),
    /** The root account's password: a secret, from OpenBao in a deployment. */
    ROOT_ACCOUNT_PASSWORD: z.string().min(16).max(256).optional(),
    /**
     * How Pistis sends its emails (verifying an address, resetting a
     * password): `smtp` through `SMTP_URL` (Mailpit locally; Resend and SES
     * accept SMTP too), `log` writes them to the log instead (development
     * only: the links are in the log).
     */
    EMAIL_DRIVER: z.enum(['log', 'smtp']).default('log'),
    /** The SMTP server, `smtp://` or `smtps://`, with its login (a secret). */
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    /** Who Pistis's emails are from. */
    EMAIL_FROM: z
      .string()
      .min(3)
      .default('Aether-os <no-reply@aether-os.local>'),
    /** How long a link to verify an email address works (a day). */
    EMAIL_VERIFICATION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(600)
      .max(604_800)
      .default(86_400),
    /** How long a link to reset a password works (30 minutes). */
    PASSWORD_RESET_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(300)
      .max(86_400)
      .default(1800),
    /** Requests for those emails allowed per client address and hour. */
    ACCOUNT_EMAILS_PER_IP: z.coerce.number().int().min(1).default(20),
    /** Requests for those emails allowed per login and hour. */
    ACCOUNT_EMAILS_PER_LOGIN: z.coerce.number().int().min(1).default(3),
    /** Polis's API: memberships and organization status for organization tokens. */
    POLIS_URL: z.url({ protocol: /^https?$/ }),
    /**
     * Failed password sign-ins allowed per client address in a window
     * (`RateLimits`); successful ones don't count.
     */
    SIGN_IN_FAILURES_PER_IP: z.coerce.number().int().min(1).default(100),
    /** Failed password sign-ins allowed per login in a window. */
    SIGN_IN_FAILURES_PER_LOGIN: z.coerce.number().int().min(1).default(10),
    /**
     * Wrong second-factor codes allowed per user in the same window: past
     * it the pending sign-in ends, and the person starts again with their
     * password (`../docs/mfa.md`, Signing in).
     */
    SECOND_FACTOR_FAILURES_PER_USER: z.coerce.number().int().min(1).default(5),
    /** The window for both, in seconds (15 minutes). */
    SIGN_IN_FAILURE_WINDOW_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(86_400)
      .default(900),
    /** Requests to the token endpoint per client address and minute; 0 turns the limit off. */
    TOKEN_REQUESTS_PER_IP_PER_MINUTE: z.coerce
      .number()
      .int()
      .min(0)
      .default(600),
    /**
     * Which proxies' `X-Forwarded-For` Pistis believes, to know a client's
     * address: Express's `trust proxy` (a hop count, `true`, `false`, or
     * comma-separated addresses, subnets and the names `loopback`,
     * `linklocal`, `uniquelocal`). By default proxies on private networks,
     * as in a cluster behind its ingress.
     */
    TRUST_PROXY: z
      .string()
      .default('loopback, linklocal, uniquelocal')
      .transform((value): boolean | number | string => {
        const trimmed = value.trim();
        if (trimmed === 'true' || trimmed === 'false') {
          return trimmed === 'true';
        }
        return /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
      }),
    /**
     * The erasure ledger (`../docs/backups.md`, Deletions): `user.deleted`
     * written to the backup bucket's `erasures/`, for a restore. Faber sets
     * it with backups; without `ERASURE_LEDGER_BUCKET` there's none.
     */
    ...zErasureLedgerEnv.shape,
  })
  .superRefine((env, ctx) => {
    if (env.ROOT_ACCOUNT_ENABLED && !env.ROOT_ACCOUNT_PASSWORD) {
      ctx.addIssue({
        code: 'custom',
        path: ['ROOT_ACCOUNT_PASSWORD'],
        message: 'is required with ROOT_ACCOUNT_ENABLED=true',
      });
    }
    if (env.EMAIL_DRIVER === 'smtp' && !env.SMTP_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_URL'],
        message: 'is required with EMAIL_DRIVER=smtp',
      });
    }
    if (env.NODE_ENV !== 'production') {
      return;
    }
    env.PISTIS_UPSTREAM_PROVIDERS.forEach((provider, index) => {
      if (!provider.issuer.startsWith('https:')) {
        ctx.addIssue({
          code: 'custom',
          path: ['PISTIS_UPSTREAM_PROVIDERS', index, 'issuer'],
          message: 'must be https in production',
        });
      }
    });
    for (const key of [
      'PISTIS_SIGNING_KEYS',
      'PISTIS_COOKIE_KEYS',
      'PISTIS_CLIENTS',
      'MFA_ENCRYPTION_KEYS',
    ] as const) {
      if (!env[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'is required in production',
        });
      }
    }
  })
  .transform((env) => ({
    ...env,
    PISTIS_CLIENTS: env.PISTIS_CLIENTS ?? DEV_CLIENTS,
  }));

export type Env = z.infer<typeof zEnv>;
