import { CommandFailedError } from '../errors.js';
import type { Run } from '../commands/run.js';
import { claimsOf, type TokenClaims } from './credentials.js';
import { listenOnLoopback } from './loopback.js';
import { isRefusal, PLATFORM_RESOURCE, type PendingSignIn } from './pistis.js';

export interface SignedIn {
  sub: string;
  name: string | null;
  email: string | null;
  resource: string;
  claims: TokenClaims;
}

/**
 * Signs the person in to a resource (the platform or an organization) in the
 * browser (CLAUDE.md, Authentication) and keeps the refresh token beside the
 * others of this platform. The run's `--no-browser` only prints the address.
 */
export async function signInWithBrowser(
  run: Run,
  resource: string,
): Promise<SignedIn> {
  const { deps, output, options } = run;
  const { pistis } = run.credentials();
  const previous = await run.credentials().signIn();

  let pending: PendingSignIn | undefined;
  const loopback = await listenOnLoopback(() => pending?.state ?? '');
  try {
    pending = await pistis.startSignIn(loopback.redirectUri, resource);
    const url = pending.url.href;
    const opened = options.browser !== false && (await deps.openBrowser(url));
    output.note(
      opened
        ? `Opened your browser to sign in at ${pistis.issuer}. If it didn't open, go to:\n${url}`
        : `Open this address in a browser to sign in:\n${url}`,
    );
    const callback = await loopback.callback(deps.loginTimeoutMs);
    let tokens;
    try {
      tokens = await pistis.finishSignIn(callback, pending);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      const reason =
        callback.searchParams.get('error_description') ??
        callback.searchParams.get('error');
      throw new CommandFailedError(
        `Pistis refused the sign-in${reason ? `: ${reason}` : ''}.`,
        resource === PLATFORM_RESOURCE
          ? undefined
          : "Check that you're a member of that organization.",
      );
    }
    const identity = tokens.identity;
    if (!identity || !tokens.refreshToken) {
      throw new CommandFailedError(
        'Pistis gave no refresh token, so the sign-in could not be kept.',
      );
    }
    // Another person's sign-in to this platform is replaced, never mixed.
    const kept = previous?.sub === identity.sub ? previous.refreshTokens : {};
    await deps.tokenStore.write({
      issuer: pistis.issuer,
      sub: identity.sub,
      name: identity.name,
      email: identity.email,
      refreshTokens: { ...kept, [resource]: tokens.refreshToken },
    });
    return {
      ...identity,
      resource,
      claims: claimsOf(tokens.accessToken),
    };
  } finally {
    await loopback.close();
  }
}
