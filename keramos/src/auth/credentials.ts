import { NotSignedInError } from '../errors.js';
import {
  isRefusal,
  organizationResource,
  Pistis,
  PLATFORM_RESOURCE,
  type Tokens,
} from './pistis.js';
import type { StoredSignIn, TokenStore } from './token-store.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The resource a token is for: an organization given by ID, else the platform. */
export function resourceFor(organization: string | undefined): string {
  return organization && UUID.test(organization)
    ? organizationResource(organization)
    : PLATFORM_RESOURCE;
}

/** What an access token says, unverified: for showing, never for deciding (services verify). */
export interface TokenClaims {
  sub: string;
  subType: string | null;
  organizationId: string | null;
  organizationRoles: string[];
  expiresAt: Date | null;
}

export function claimsOf(accessToken: string): TokenClaims {
  const claims = decodePayload(accessToken);
  return {
    sub: typeof claims.sub === 'string' ? claims.sub : '',
    subType: typeof claims.sub_type === 'string' ? claims.sub_type : null,
    organizationId: typeof claims.org_id === 'string' ? claims.org_id : null,
    organizationRoles: Array.isArray(claims.org_roles)
      ? claims.org_roles.map(String)
      : [],
    expiresAt:
      typeof claims.exp === 'number' ? new Date(claims.exp * 1000) : null,
  };
}

/** Refresh a minute before the access token expires. */
const MARGIN_MS = 60_000;

/**
 * Access tokens for a run of Keramos: a service account's from
 * KERAMOS_API_KEY when it's set (never stored), else the person's, refreshed
 * from the token store (refresh tokens rotate: the new one is stored before
 * the access token is used). Kept in memory for the run.
 */
export class Credentials {
  private readonly cache = new Map<string, Tokens>();

  constructor(
    readonly pistis: Pistis,
    private readonly store: TokenStore,
    private readonly apiKey: string | undefined,
  ) {}

  /** Whether this run acts as a service account (KERAMOS_API_KEY). */
  get usesApiKey(): boolean {
    return Boolean(this.apiKey);
  }

  /** The stored sign-in to this platform, if any (never with an API key). */
  signIn(): Promise<StoredSignIn | undefined> {
    return this.usesApiKey
      ? Promise.resolve(undefined)
      : this.store.read(this.pistis.issuer);
  }

  async accessToken(resource: string): Promise<string> {
    const cached = this.cache.get(this.apiKey ? 'api-key' : resource);
    if (cached && cached.expiresAt - MARGIN_MS > Date.now())
      return cached.accessToken;
    if (this.apiKey) {
      // A service account's token is for its own organization, whatever was asked.
      const tokens = await this.pistis.exchangeApiKey(this.apiKey);
      this.cache.set('api-key', tokens);
      return tokens.accessToken;
    }

    const signIn = await this.store.read(this.pistis.issuer);
    const refreshToken = signIn?.refreshTokens[resource];
    if (!signIn || !refreshToken) {
      throw new NotSignedInError(
        signIn
          ? `Not signed in to ${resource === PLATFORM_RESOURCE ? 'the platform' : `the organization ${resource.split(':').pop()}`}.`
          : 'Not signed in.',
      );
    }
    let tokens: Tokens;
    try {
      tokens = await this.pistis.refresh(refreshToken, resource);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      // Expired, revoked, or the membership is gone: this sign-in is over.
      const { [resource]: _spent, ...rest } = signIn.refreshTokens;
      await this.store.write({ ...signIn, refreshTokens: rest });
      throw new NotSignedInError(
        'Your sign-in has ended (expired, signed out, or your access changed).',
      );
    }
    if (tokens.refreshToken) {
      await this.store.write({
        ...signIn,
        refreshTokens: {
          ...signIn.refreshTokens,
          [resource]: tokens.refreshToken,
        },
      });
    }
    this.cache.set(resource, tokens);
    return tokens.accessToken;
  }
}

function decodePayload(jwt: string): Record<string, unknown> {
  try {
    const payload = JSON.parse(
      Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8'),
    ) as unknown;
    return payload && typeof payload === 'object'
      ? (payload as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
