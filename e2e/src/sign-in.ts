import { createHash, randomBytes } from 'node:crypto';

import { ApiError } from './http.ts';

/**
 * Cookies for one host, as a browser would keep them for the sign-in (names
 * and values only: every request goes to Pistis, over one origin).
 */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  store(setCookies: string[]): void {
    for (const line of setCookies) {
      const pair = line.split(';', 1)[0];
      const eq = pair.indexOf('=');
      if (eq <= 0) {
        continue;
      }
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired =
        /;\s*max-age=0/i.test(line) || /expires=Thu, 01 Jan 1970/i.test(line);
      if (expired || value === '') {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }

  header(): string {
    return [...this.cookies]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }
}

export interface SignInOptions {
  /** Pistis's origin, e.g. `http://localhost:3003`. */
  pistis: string;
  clientId: string;
  redirectUri: string;
  login: string;
  password: string;
  /** An organization's ID for a token scoped to it; none for a user token. */
  organizationId?: string;
}

/**
 * Signs in as Iris does (`../../ui/sign-in`): the authorization code flow
 * with PKCE against Pistis, the password form on its interaction page, and
 * the code exchanged for an access token. With `organizationId` the token is
 * for that organization (`urn:aether-os:org:<id>`), with the roles Polis has.
 */
export async function signIn(options: SignInOptions): Promise<string> {
  const jar = new CookieJar();
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = new URLSearchParams({
    client_id: options.clientId,
    response_type: 'code',
    redirect_uri: options.redirectUri,
    scope: 'openid profile email api',
    state: randomBytes(8).toString('hex'),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(options.organizationId
      ? { resource: `urn:aether-os:org:${options.organizationId}` }
      : {}),
  });

  const step = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set('cookie', jar.header());
    const res = await fetch(new URL(path, options.pistis), {
      ...init,
      redirect: 'manual',
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    jar.store(res.headers.getSetCookie());
    return res;
  };

  const form = {
    method: 'POST',
    body: new URLSearchParams({
      login: options.login,
      password: options.password,
    }),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  };

  // Pistis's provider sends the browser to its interaction page (sign-in),
  // which takes the form at `<interaction>/login`, then back through consent
  // (decided by Pistis) to the redirect URI.
  let res = await step(`/oidc/auth?${params}`);
  let signedIn = false;
  for (let hops = 0; hops < 10; hops++) {
    const location = res.headers.get('location');
    if (!location || res.status < 300 || res.status >= 400) {
      throw new ApiError('Signing in', res.status, await res.text());
    }
    if (location.startsWith(options.redirectUri)) {
      return exchange(options, new URL(location), verifier);
    }
    const target = new URL(location, options.pistis);
    if (!signedIn && /^\/interaction\/[\w-]+$/.test(target.pathname)) {
      res = await step(`${target.pathname}/login`, form);
      if (res.status !== 303) {
        throw new ApiError(
          'Signing in with the password',
          res.status,
          await res.text(),
        );
      }
      signedIn = true;
      continue;
    }
    res = await step(target.pathname + target.search);
  }
  throw new Error('Signing in: too many redirects');
}

async function exchange(
  options: SignInOptions,
  callback: URL,
  verifier: string,
): Promise<string> {
  const error = callback.searchParams.get('error');
  if (error) {
    throw new Error(
      `Signing in: ${error} ${callback.searchParams.get('error_description') ?? ''}`.trim(),
    );
  }
  const code = callback.searchParams.get('code');
  if (!code) {
    throw new Error('Signing in: no code in the callback');
  }
  const res = await fetch(new URL('/oidc/token', options.pistis), {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: options.redirectUri,
      client_id: options.clientId,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) {
    throw new ApiError('Exchanging the code', res.status, body);
  }
  return body.access_token;
}

/** A platform client's own token (client credentials), e.g. the operator's. */
export async function clientToken(
  pistis: string,
  clientId: string,
  secret: string,
  scope: string,
): Promise<string> {
  const res = await fetch(new URL('/oidc/token', pistis), {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString('base64')}`,
    },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!res.ok || !body.access_token) {
    throw new ApiError(`A token for ${clientId}`, res.status, body);
  }
  return body.access_token;
}
