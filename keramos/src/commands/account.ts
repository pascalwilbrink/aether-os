import { Command } from 'commander';
import { claimsOf, resourceFor } from '../auth/credentials.js';
import { listenOnLoopback } from '../auth/loopback.js';
import {
  isRefusal,
  PLATFORM_RESOURCE,
  type PendingSignIn,
} from '../auth/pistis.js';
import { CommandFailedError, NotSignedInError, UsageError } from '../errors.js';
import { action, type Deps, type Run } from './run.js';

const describeResource = (resource: string) =>
  resource === PLATFORM_RESOURCE
    ? 'the platform'
    : `the organization ${resource.split(':').pop()}`;

const time = (date: Date | null) =>
  date ? date.toISOString().replace(/\.\d+Z$/, 'Z') : 'unknown';

/** The organization to sign in to: by ID, until `organization use` resolves slugs (step 4). */
function signInResource({ context, output }: Run): string {
  const organization = context.organization.value;
  const resource = resourceFor(organization);
  if (organization && resource === PLATFORM_RESOURCE) {
    output.note(
      `Signing in to the platform: "${organization}" isn't an organization's ID, and finding one by its slug comes with \`keramos organization use\`.`,
    );
  }
  return resource;
}

async function login(run: Run): Promise<void> {
  const { deps, output, options } = run;
  const credentials = run.credentials();
  if (credentials.usesApiKey) {
    throw new UsageError(
      'KERAMOS_API_KEY is set, so commands act as its service account.',
      'Unset it to sign in as yourself.',
    );
  }
  const { pistis } = credentials;
  // Before any browser: refuse at once where there's nowhere to keep the sign-in.
  await deps.tokenStore.check();
  const previous = await credentials.signIn();
  const resource = signInResource(run);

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
    const claims = claimsOf(tokens.accessToken);
    output.result(
      {
        platform: pistis.issuer,
        sub: identity.sub,
        name: identity.name,
        email: identity.email,
        organizationId: claims.organizationId,
        organizationRoles: claims.organizationRoles,
      },
      () =>
        `Signed in as ${identity.name ?? identity.sub}${identity.email ? ` <${identity.email}>` : ''} to ${describeResource(resource)}` +
        (claims.organizationRoles.length
          ? ` (${claims.organizationRoles.join(', ')}).`
          : '.'),
    );
  } finally {
    await loopback.close();
  }
}

async function logout(run: Run): Promise<void> {
  const { deps, output, options, context } = run;
  const credentials = run.credentials();
  if (credentials.usesApiKey) {
    output.note(
      'KERAMOS_API_KEY is set: nothing is stored to sign out of. Unset it to stop using it.',
    );
    return;
  }
  const { pistis } = credentials;
  const signIn = await credentials.signIn();
  if (!signIn) {
    output.result({ signedOut: [] }, () => 'Not signed in.');
    return;
  }
  const current = resourceFor(context.organization.value);
  const resources = options.all
    ? Object.keys(signIn.refreshTokens)
    : [current].filter((r) => r in signIn.refreshTokens);
  let unreachable = false;
  for (const resource of resources) {
    try {
      await pistis.revoke(signIn.refreshTokens[resource] ?? '');
    } catch (error) {
      // A token Pistis no longer knows is signed out already; one it can't hear about is still forgotten here.
      if (!isRefusal(error)) unreachable = true;
    }
  }
  const left = Object.fromEntries(
    Object.entries(signIn.refreshTokens).filter(
      ([resource]) => !resources.includes(resource),
    ),
  );
  if (Object.keys(left).length)
    await deps.tokenStore.write({ ...signIn, refreshTokens: left });
  else await deps.tokenStore.delete(pistis.issuer);

  if (unreachable)
    output.note(
      "Pistis couldn't be reached to revoke the sign-in; Keramos forgot it anyway.",
    );
  output.result({ signedOut: resources, remaining: Object.keys(left) }, () => {
    if (!resources.length) {
      return `Not signed in to ${describeResource(current)}. Signed in to: ${Object.keys(left).map(describeResource).join(', ')} (\`--all\` signs out of every one).`;
    }
    const lines = [
      `Signed out of ${resources.map(describeResource).join(', ')}.`,
    ];
    if (Object.keys(left).length)
      lines.push(
        `Still signed in to ${Object.keys(left).map(describeResource).join(', ')}.`,
      );
    lines.push(
      "Your browser's session at Pistis stays: sign out there too on a shared computer.",
    );
    return lines.join('\n');
  });
}

async function whoami(run: Run): Promise<void> {
  const { output, context } = run;
  const credentials = run.credentials();
  const signIn = await credentials.signIn();
  const claims = claimsOf(
    await credentials.accessToken(resourceFor(context.organization.value)),
  );
  const data = {
    sub: claims.sub,
    subType: claims.subType,
    name: signIn?.name ?? null,
    email: signIn?.email ?? null,
    organizationId: claims.organizationId,
    organizationRoles: claims.organizationRoles,
  };
  output.result(data, () =>
    [
      claims.subType === 'service_account'
        ? `Service account ${claims.sub} (KERAMOS_API_KEY)`
        : `${data.name ?? claims.sub}${data.email ? ` <${data.email}>` : ''} (user ${claims.sub})`,
      claims.organizationId
        ? `Organization: ${claims.organizationId}${claims.organizationRoles.length ? ` (${claims.organizationRoles.join(', ')})` : ''}`
        : 'Organization: none chosen (signed in to the platform)',
    ].join('\n'),
  );
}

async function status(run: Run): Promise<void> {
  const { output, context } = run;
  const credentials = run.credentials();
  const resource = resourceFor(context.organization.value);
  const platform = credentials.pistis.issuer;
  if (credentials.usesApiKey) {
    const claims = claimsOf(await credentials.accessToken(resource));
    output.result(
      {
        platform,
        signedIn: true,
        apiKey: true,
        sub: claims.sub,
        organizationId: claims.organizationId,
        expiresAt: claims.expiresAt,
      },
      () =>
        `Using KERAMOS_API_KEY at ${platform}: service account ${claims.sub} in ${claims.organizationId ?? 'no organization'}, its token valid until ${time(claims.expiresAt)}.`,
    );
    return;
  }
  const signIn = await credentials.signIn();
  if (!signIn) throw new NotSignedInError(`Not signed in to ${platform}.`);
  const resources = Object.keys(signIn.refreshTokens);
  // Asking Pistis is the only way to know the sign-in still holds.
  const claims = resources.includes(resource)
    ? claimsOf(await credentials.accessToken(resource))
    : undefined;
  output.result(
    {
      platform,
      signedIn: Boolean(claims),
      apiKey: false,
      sub: signIn.sub,
      name: signIn.name,
      email: signIn.email,
      resources,
      resource,
      expiresAt: claims?.expiresAt ?? null,
    },
    () =>
      [
        `Signed in at ${platform} as ${signIn.name ?? signIn.sub}${signIn.email ? ` <${signIn.email}>` : ''}, to ${resources.map(describeResource).join(', ') || 'nothing'}.`,
        claims
          ? `For ${describeResource(resource)}: a token valid until ${time(claims.expiresAt)}, refreshed as needed.`
          : `Not signed in to ${describeResource(resource)}: run \`keramos account login\`.`,
      ].join('\n'),
  );
  if (!claims)
    throw new NotSignedInError(
      `Not signed in to ${describeResource(resource)}.`,
    );
}

/** Signing in through Pistis (CLAUDE.md, Authentication). */
export function accountCommand(deps: Deps): Command {
  const account = new Command('account').description(
    'Signing in through Pistis',
  );

  account
    .command('login')
    .description(
      'Sign in in the browser, to the organization given by ID or the platform (remote)',
    )
    .option(
      '--no-browser',
      'print the address to open instead of opening a browser',
    )
    .addHelpText(
      'after',
      "\nSigns in with the authorization code flow and PKCE, Pistis's page in your browser coming back to\nKeramos on 127.0.0.1. The sign-in is kept in your system's credential store; where there's none, use\na service account's API key in KERAMOS_API_KEY.\n\nExamples:\n  keramos account login\n  keramos account login --organization 0193c0de-0000-7000-8000-000000000001",
    )
    .action(action(deps, login));

  account
    .command('logout')
    .description(
      'Sign out of the organization (or the platform), revoking the sign-in at Pistis (remote)',
    )
    .option('--all', 'every organization on this platform')
    .action(action(deps, logout));

  account
    .command('whoami')
    .description(
      'The signed-in person, the organization and their roles there (remote: refreshes the token)',
    )
    .action(action(deps, whoami));

  account
    .command('status')
    .description(
      "Whether you're signed in and until when; exit code 3 when not (remote)",
    )
    .action(action(deps, status));

  return account;
}
