// This file is generated from pistis.asyncapi.yaml by aether-asyncapi-types
// (@aether-os/contracts). Do not edit it by hand; run `pnpm generate:api`.

/**
 * Payload of `api-key.created`.
 */
export interface ApiKeyCreated {
  apiKeyId: string;
  serviceAccountId: string;
  name: string;
  /**
   * The key's first characters, to recognise it.
   */
  prefix: string;
  expiresAt: string | null;
  /**
   * The one project its tokens are limited to (docs/agent-calls.md); absent or null for the organization.
   */
  projectId?: string | null;
  /**
   * The only agents its tokens may call; absent or null for any.
   */
  agentIds?: string[] | null;
}

/**
 * Payload of `api-key.revoked`.
 */
export interface ApiKeyRevoked {
  apiKeyId: string;
  serviceAccountId: string;
  name: string;
  /**
   * The key's first characters, to recognise it.
   */
  prefix: string;
  expiresAt: string | null;
  /**
   * The one project its tokens are limited to (docs/agent-calls.md); absent or null for the organization.
   */
  projectId?: string | null;
  /**
   * The only agents its tokens may call; absent or null for any.
   */
  agentIds?: string[] | null;
}

/**
 * Payload of `service-account.created`.
 */
export interface ServiceAccountCreated {
  serviceAccountId: string;
  name: string;
  status: 'active' | 'disabled';
}

/**
 * Payload of `service-account.disabled`.
 */
export interface ServiceAccountDisabled {
  serviceAccountId: string;
  name: string;
  status: 'active' | 'disabled';
}

/**
 * Payload of `service-account.enabled`.
 */
export interface ServiceAccountEnabled {
  serviceAccountId: string;
  name: string;
  status: 'active' | 'disabled';
}

/**
 * Payload of `sign-in.failed`.
 */
export interface SignInFailed {
  userId: string;
  clientId: string;
  /**
   * How they tried (never `session`).
   */
  method: 'password' | 'external';
  provider: string | null;
  /**
   * `invalid_credentials`: a wrong password; `user_disabled`: the account is disabled; `invalid_second_factor`: the right password, then a wrong code from an authenticator app or a wrong recovery code (`docs/mfa.md`).
   */
  reason: 'invalid_credentials' | 'user_disabled' | 'invalid_second_factor';
}

/**
 * Payload of `sign-in.succeeded`.
 */
export interface SignInSucceeded {
  userId: string;
  /**
   * The app signed in to (an OIDC client, e.g. `iris`, `atlas`).
   */
  clientId: string;
  /**
   * `password`: Pistis's own login and password; `external`: an external OpenID Connect provider (`provider` names it); `passkey`: a passkey alone, no password (`docs/mfa.md`, step 6); `session`: Pistis's sign-in session from earlier (no credentials asked again, e.g. switching organization).
   */
  method: 'password' | 'external' | 'passkey' | 'session';
  /**
   * The external provider's id in Pistis, for `external`; else null.
   */
  provider: string | null;
}

/**
 * Payload of `user.created`.
 */
export interface UserCreated {
  userId: string;
  displayName: string;
  /**
   * Contact only; never used to find or link a user.
   */
  email: string | null;
  status: 'active' | 'disabled';
  /**
   * Whether `email` is verified (one of the user's linked identities last reported `email_verified` for this address); Polis applies invitations only to verified addresses. Absent from events published before Pistis had it, which means not verified.
   */
  emailVerified?: boolean;
  /**
   * Whether the user has a second factor (`docs/mfa.md`). Absent from events published before Pistis had it, which means none.
   */
  mfaEnabled?: boolean;
}

/**
 * Payload of `user.deleted`.
 */
export interface UserDeleted {
  userId: string;
}

/**
 * Payload of `user.disabled`.
 */
export interface UserDisabled {
  userId: string;
  displayName: string;
  /**
   * Contact only; never used to find or link a user.
   */
  email: string | null;
  status: 'active' | 'disabled';
  /**
   * Whether `email` is verified (one of the user's linked identities last reported `email_verified` for this address); Polis applies invitations only to verified addresses. Absent from events published before Pistis had it, which means not verified.
   */
  emailVerified?: boolean;
  /**
   * Whether the user has a second factor (`docs/mfa.md`). Absent from events published before Pistis had it, which means none.
   */
  mfaEnabled?: boolean;
}

/**
 * Payload of `user.enabled`.
 */
export interface UserEnabled {
  userId: string;
  displayName: string;
  /**
   * Contact only; never used to find or link a user.
   */
  email: string | null;
  status: 'active' | 'disabled';
  /**
   * Whether `email` is verified (one of the user's linked identities last reported `email_verified` for this address); Polis applies invitations only to verified addresses. Absent from events published before Pistis had it, which means not verified.
   */
  emailVerified?: boolean;
  /**
   * Whether the user has a second factor (`docs/mfa.md`). Absent from events published before Pistis had it, which means none.
   */
  mfaEnabled?: boolean;
}

/**
 * Payload of `user.updated`.
 */
export interface UserUpdated {
  userId: string;
  displayName: string;
  /**
   * Contact only; never used to find or link a user.
   */
  email: string | null;
  status: 'active' | 'disabled';
  /**
   * Whether `email` is verified (one of the user's linked identities last reported `email_verified` for this address); Polis applies invitations only to verified addresses. Absent from events published before Pistis had it, which means not verified.
   */
  emailVerified?: boolean;
  /**
   * Whether the user has a second factor (`docs/mfa.md`). Absent from events published before Pistis had it, which means none.
   */
  mfaEnabled?: boolean;
}

/** Every Pistis event type, mapped to its payload. */
export interface PistisEventPayloads {
  'api-key.created': ApiKeyCreated;
  'api-key.revoked': ApiKeyRevoked;
  'service-account.created': ServiceAccountCreated;
  'service-account.disabled': ServiceAccountDisabled;
  'service-account.enabled': ServiceAccountEnabled;
  'sign-in.failed': SignInFailed;
  'sign-in.succeeded': SignInSucceeded;
  'user.created': UserCreated;
  'user.deleted': UserDeleted;
  'user.disabled': UserDisabled;
  'user.enabled': UserEnabled;
  'user.updated': UserUpdated;
}

export type PistisEventType = keyof PistisEventPayloads;

/** Every Pistis event type in the spec. */
export const PISTIS_EVENT_TYPES = [
  'api-key.created',
  'api-key.revoked',
  'service-account.created',
  'service-account.disabled',
  'service-account.enabled',
  'sign-in.failed',
  'sign-in.succeeded',
  'user.created',
  'user.deleted',
  'user.disabled',
  'user.enabled',
  'user.updated',
] as const satisfies readonly PistisEventType[];
