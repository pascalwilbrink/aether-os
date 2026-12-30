import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, type JWK, SignJWT } from 'jose';

/** A person the fake signs in, and their roles per organization. */
export interface FakePerson {
  sub: string;
  name: string;
  email: string;
  roles: Record<string, string[]>;
}

interface Grant {
  sub: string;
  resource: string;
  revoked: boolean;
}

/**
 * A minimal Pistis for Keramos's tests: discovery, keys, the authorization
 * endpoint (signing `person` in at once, as Pistis does with a session),
 * the token endpoint (codes with PKCE, refresh tokens that rotate, API keys
 * exchanged), revocation. It checks what the real one checks of Keramos:
 * the client, a loopback redirect, PKCE, the resource.
 */
export class FakePistis {
  person: FakePerson = {
    sub: '0193c0de-0000-7000-8000-00000000a0a0',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    roles: {},
  };
  /** API key → service account's ID and organization. */
  readonly apiKeys = new Map<string, { sub: string; organizationId: string }>();
  /** Set to refuse the next sign-ins, as for an organization one isn't a member of. */
  refuseSignIn: string | undefined;
  /** Each organization's service accounts, as `GET …/service-accounts` lists them. */
  readonly serviceAccounts = new Map<
    string,
    { id: string; name: string; status: 'active' | 'disabled' }[]
  >();
  /** Every refresh token issued, with its grant. */
  readonly refreshTokens = new Map<string, Grant>();
  readonly requests: string[] = [];
  accessTokenSeconds = 600;

  private readonly codes = new Map<
    string,
    { challenge: string; redirectUri: string; resource: string; nonce: string }
  >();
  private server?: Server;
  private key?: { privateKey: CryptoKey; jwk: JWK };
  url = '';

  get issuer(): string {
    return `${this.url}/oidc`;
  }

  async start(): Promise<this> {
    const { privateKey, publicKey } = await generateKeyPair('ES256');
    this.key = {
      privateKey,
      jwk: {
        ...(await exportJWK(publicKey)),
        kid: 'k1',
        alg: 'ES256',
        use: 'sig',
      },
    };
    this.server = createServer((request, response) => {
      this.handle(request)
        .then(({ status, headers, body }) => {
          response.writeHead(status, headers).end(body);
        })
        .catch((error: unknown) => {
          response.writeHead(500).end(String(error));
        });
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(0, '127.0.0.1', resolve),
    );
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      this.server?.closeAllConnections();
      this.server?.close(() => resolve());
    });
  }

  /** A browser for the sign-in: follows Pistis's redirect back to Keramos's loopback. */
  readonly browser = async (url: string): Promise<boolean> => {
    const answer = await fetch(url, { redirect: 'manual' });
    const location = answer.headers.get('location');
    if (location) await fetch(location);
    return true;
  };

  private async handle(request: IncomingMessage) {
    const url = new URL(request.url ?? '/', this.url);
    const body = new URLSearchParams(await read(request));
    this.requests.push(
      `${request.method} ${url.pathname}${body.get('grant_type') ? ` ${body.get('grant_type')}` : ''}`,
    );
    const json = (status: number, value: unknown) => ({
      status,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value),
    });
    const oauthError = (error: string) => json(400, { error });

    const accounts = url.pathname.match(
      /^\/v1\/organizations\/([^/]+)\/service-accounts$/,
    );
    if (request.method === 'GET' && accounts) {
      const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      const claims = token
        ? (JSON.parse(
            Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(),
          ) as Record<string, unknown>)
        : undefined;
      if (!claims) return json(401, { status: 401, title: 'No token.' });
      if (claims.org_id !== accounts[1])
        return json(403, {
          status: 403,
          title: 'Forbidden',
          detail: 'Not with a token for another organization.',
        });
      return json(200, {
        items: (this.serviceAccounts.get(accounts[1]!) ?? []).map((a) => ({
          ...a,
          organizationId: accounts[1],
          description: '',
          createdBy: this.person.sub,
          createdAt: '2026-12-30T10:00:00.000Z',
          updatedAt: '2026-12-30T10:00:00.000Z',
        })),
        nextCursor: null,
      });
    }

    switch (`${request.method} ${url.pathname}`) {
      case 'GET /oidc/.well-known/openid-configuration':
        return json(200, {
          issuer: this.issuer,
          authorization_endpoint: `${this.issuer}/auth`,
          token_endpoint: `${this.issuer}/token`,
          revocation_endpoint: `${this.issuer}/token/revocation`,
          jwks_uri: `${this.issuer}/jwks`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          id_token_signing_alg_values_supported: ['ES256'],
        });
      case 'GET /oidc/jwks':
        return json(200, { keys: [this.key!.jwk] });
      case 'GET /oidc/auth': {
        const q = url.searchParams;
        const redirectUri = q.get('redirect_uri') ?? '';
        if (
          q.get('client_id') !== 'keramos' ||
          !/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(redirectUri) ||
          q.get('code_challenge_method') !== 'S256' ||
          !q.get('code_challenge') ||
          q.get('prompt') !== 'consent' ||
          !q.get('scope')?.split(' ').includes('offline_access')
        ) {
          return oauthError('invalid_request');
        }
        const back = new URL(redirectUri);
        back.searchParams.set('state', q.get('state') ?? '');
        const resource = q.get('resource') ?? 'urn:aether-os';
        const organization = resource.match(/^urn:aether-os:org:(.+)$/)?.[1];
        if (
          this.refuseSignIn ||
          (organization && !this.person.roles[organization])
        ) {
          back.searchParams.set('error', 'access_denied');
          back.searchParams.set(
            'error_description',
            this.refuseSignIn ?? 'not a member of this organization',
          );
        } else {
          const code = randomUUID();
          this.codes.set(code, {
            challenge: q.get('code_challenge')!,
            redirectUri,
            resource,
            nonce: q.get('nonce') ?? '',
          });
          back.searchParams.set('code', code);
        }
        return { status: 303, headers: { location: back.href }, body: '' };
      }
      case 'POST /oidc/token':
        return this.token(body, json, oauthError);
      case 'POST /oidc/token/revocation': {
        const grant = this.refreshTokens.get(body.get('token') ?? '');
        if (grant) grant.revoked = true;
        return { status: 200, headers: {}, body: '' };
      }
      default:
        return { status: 404, headers: {}, body: '' };
    }
  }

  private async token(
    body: URLSearchParams,
    json: (
      status: number,
      value: unknown,
    ) => { status: number; headers: Record<string, string>; body: string },
    oauthError: (error: string) => ReturnType<typeof json>,
  ) {
    switch (body.get('grant_type')) {
      case 'authorization_code': {
        const code = this.codes.get(body.get('code') ?? '');
        this.codes.delete(body.get('code') ?? '');
        const verifier = body.get('code_verifier') ?? '';
        if (
          !code ||
          body.get('client_id') !== 'keramos' ||
          body.get('redirect_uri') !== code.redirectUri ||
          createHash('sha256').update(verifier).digest('base64url') !==
            code.challenge
        ) {
          return oauthError('invalid_grant');
        }
        return json(200, {
          ...(await this.tokensFor(this.person.sub, code.resource)),
          id_token: await this.sign(
            {
              sub: this.person.sub,
              name: this.person.name,
              email: this.person.email,
              nonce: code.nonce,
            },
            'keramos',
          ),
        });
      }
      case 'refresh_token': {
        const old = body.get('refresh_token') ?? '';
        const grant = this.refreshTokens.get(old);
        if (!grant || grant.revoked || body.get('client_id') !== 'keramos')
          return oauthError('invalid_grant');
        if ((body.get('resource') ?? grant.resource) !== grant.resource)
          return oauthError('invalid_target');
        // Rotation: the old token is spent.
        grant.revoked = true;
        return json(200, await this.tokensFor(grant.sub, grant.resource));
      }
      case 'urn:ietf:params:oauth:grant-type:token-exchange': {
        const account = this.apiKeys.get(body.get('subject_token') ?? '');
        if (
          body.get('client_id') !== 'api-key' ||
          body.get('subject_token_type') !==
            'urn:aether-os:token-type:api-key' ||
          !account
        ) {
          return oauthError('invalid_grant');
        }
        return json(200, {
          access_token: await this.sign({
            sub: account.sub,
            sub_type: 'service_account',
            org_id: account.organizationId,
            org_roles: ['member'],
          }),
          issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
          token_type: 'Bearer',
          expires_in: this.accessTokenSeconds,
        });
      }
      default:
        return oauthError('unsupported_grant_type');
    }
  }

  private async tokensFor(sub: string, resource: string) {
    const organization = resource.match(/^urn:aether-os:org:(.+)$/)?.[1];
    const refreshToken = randomBytes(24).toString('base64url');
    this.refreshTokens.set(refreshToken, { sub, resource, revoked: false });
    return {
      access_token: await this.sign({
        sub,
        sub_type: 'user',
        ...(organization
          ? {
              org_id: organization,
              org_roles: this.person.roles[organization] ?? [],
            }
          : {}),
      }),
      refresh_token: refreshToken,
      token_type: 'Bearer',
      expires_in: this.accessTokenSeconds,
      scope: 'openid profile email api offline_access',
    };
  }

  private sign(
    claims: Record<string, unknown>,
    audience = 'aether-os',
  ): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
      .setIssuer(this.issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(`${this.accessTokenSeconds}s`)
      .sign(this.key!.privateKey);
  }
}

function read(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => (data += chunk));
    request.on('end', () => resolve(data));
    request.on('error', reject);
  });
}
