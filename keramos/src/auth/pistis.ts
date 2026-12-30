import * as client from 'openid-client';
import { CommandFailedError, NotSignedInError } from '../errors.js';

/** The platform resource and an organization's (Pistis's resources.ts). */
export const PLATFORM_RESOURCE = 'urn:aether-os';
export const organizationResource = (organizationId: string) =>
  `${PLATFORM_RESOURCE}:org:${organizationId}`;

/** Keramos's public native client at Pistis, the same in every deployment. */
export const CLIENT_ID = 'keramos';
/** Pistis's own client for exchanging API keys (token exchange). */
const API_KEY_CLIENT_ID = 'api-key';
const API_KEY_TOKEN_TYPE = 'urn:aether-os:token-type:api-key';
const TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';

const SCOPE = 'openid profile email api offline_access';

export interface Tokens {
  accessToken: string;
  /** When the access token expires, in milliseconds since the epoch. */
  expiresAt: number;
  refreshToken?: string;
  /** The ID token's claims, at sign-in. */
  identity?: { sub: string; name: string | null; email: string | null };
}

/** A sign-in started: the URL to open and what finishing it needs. */
export interface PendingSignIn {
  url: URL;
  redirectUri: string;
  state: string;
  nonce: string;
  codeVerifier: string;
}

/** Whether Pistis refused (an OAuth error), as opposed to not answering. */
export function isRefusal(error: unknown): boolean {
  return (
    (error instanceof client.ResponseBodyError && error.status < 500) ||
    error instanceof client.AuthorizationResponseError
  );
}

/**
 * Pistis as Keramos uses it, through openid-client: discovery, the code flow
 * with PKCE to a loopback address, refreshing, revoking, exchanging an API key.
 */
export class Pistis {
  private configuration?: Promise<client.Configuration>;

  /** `pistisUrl`: Pistis's base URL; its issuer is that plus `/oidc`. */
  constructor(private readonly pistisUrl: string) {}

  get issuer(): string {
    return `${this.pistisUrl.replace(/\/+$/, '')}/oidc`;
  }

  private config(): Promise<client.Configuration> {
    this.configuration ??= client
      .discovery(new URL(this.issuer), CLIENT_ID, undefined, client.None(), {
        // Plain http only for a local platform.
        execute: this.issuer.startsWith('http:')
          ? [client.allowInsecureRequests]
          : [],
      })
      .catch((error: unknown) => {
        this.configuration = undefined;
        throw unreachable(this.issuer, error);
      });
    return this.configuration;
  }

  async startSignIn(
    redirectUri: string,
    resource: string,
  ): Promise<PendingSignIn> {
    const codeVerifier = client.randomPKCECodeVerifier();
    const state = client.randomState();
    const nonce = client.randomNonce();
    const url = client.buildAuthorizationUrl(await this.config(), {
      redirect_uri: redirectUri,
      scope: SCOPE,
      // Refresh tokens need consent; Pistis grants it without a page.
      prompt: 'consent',
      resource,
      state,
      nonce,
      code_challenge: await client.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
    return { url, redirectUri, state, nonce, codeVerifier };
  }

  /** Redeems the code from the callback's URL. */
  async finishSignIn(callback: URL, pending: PendingSignIn): Promise<Tokens> {
    const config = await this.config();
    const tokens = await this.call(() =>
      client.authorizationCodeGrant(config, callback, {
        pkceCodeVerifier: pending.codeVerifier,
        expectedState: pending.state,
        expectedNonce: pending.nonce,
        idTokenExpected: true,
      }),
    );
    const claims = tokens.claims();
    if (!claims) throw new CommandFailedError('Pistis returned no ID token.');
    return {
      ...toTokens(tokens),
      identity: {
        sub: claims.sub,
        name: typeof claims.name === 'string' ? claims.name : null,
        email: typeof claims.email === 'string' ? claims.email : null,
      },
    };
  }

  /** A new access token (and the rotated refresh token) for a resource. */
  async refresh(refreshToken: string, resource: string): Promise<Tokens> {
    const config = await this.config();
    return toTokens(
      await this.call(() =>
        client.refreshTokenGrant(config, refreshToken, { resource }),
      ),
    );
  }

  /** Signs a refresh token out at Pistis (best effort: a token already gone is fine). */
  async revoke(refreshToken: string): Promise<void> {
    const config = await this.config();
    await this.call(() =>
      client.tokenRevocation(config, refreshToken, {
        token_type_hint: 'refresh_token',
      }),
    );
  }

  /** A service account's token for its API key (KERAMOS_API_KEY). */
  async exchangeApiKey(apiKey: string): Promise<Tokens> {
    const metadata = (await this.config()).serverMetadata();
    const config = new client.Configuration(
      metadata,
      API_KEY_CLIENT_ID,
      undefined,
      client.None(),
    );
    if (this.issuer.startsWith('http:')) client.allowInsecureRequests(config);
    try {
      return toTokens(
        await client.genericGrantRequest(config, TOKEN_EXCHANGE, {
          subject_token: apiKey,
          subject_token_type: API_KEY_TOKEN_TYPE,
        }),
      );
    } catch (error) {
      if (isRefusal(error)) {
        throw new NotSignedInError(
          'Pistis refused KERAMOS_API_KEY (unknown, revoked or expired, or its account is disabled).',
        );
      }
      throw unreachable(this.issuer, error);
    }
  }

  private async call<T>(request: () => Promise<T>): Promise<T> {
    await this.config();
    try {
      return await request();
    } catch (error) {
      if (isRefusal(error)) throw error;
      throw unreachable(this.issuer, error);
    }
  }
}

function toTokens(
  response: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers,
): Tokens {
  return {
    accessToken: response.access_token,
    expiresAt: Date.now() + (response.expiresIn() ?? 300) * 1000,
    ...(response.refresh_token ? { refreshToken: response.refresh_token } : {}),
  };
}

function unreachable(issuer: string, error: unknown): CommandFailedError {
  const cause = error instanceof Error ? error.message : String(error);
  return new CommandFailedError(
    `Pistis can't be reached at ${issuer} (${cause}).`,
    'Check the profile: `keramos config get services.pistis.url`.',
  );
}
