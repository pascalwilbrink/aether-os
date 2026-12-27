/**
 * Pistis's own pages: sign-in and errors. Plain server-rendered HTML with no
 * scripts or external assets; Iris can take over the look later.
 */
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · Aether-os</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; margin: 0; background: #f6f6f8; color: #1d1d22; }
  main { background: #fff; padding: 2rem; border-radius: 12px; box-shadow: 0 1px 4px #0002; width: min(22rem, 90vw); }
  h1 { font-size: 1.25rem; margin: 0 0 1.25rem; }
  label { display: block; margin: 0 0 .75rem; font-size: .9rem; }
  input { display: block; width: 100%; box-sizing: border-box; margin-top: .25rem; padding: .55rem; font: inherit; border: 1px solid #c8c8d0; border-radius: 6px; }
  button.secondary { margin-top: .5rem; background: transparent; color: inherit; border: 1px solid #c8c8d0; }
  button { width: 100%; padding: .6rem; font: inherit; border: 0; border-radius: 6px; background: #3b46d6; color: #fff; cursor: pointer; }
  .error { color: #b3261e; margin: 0 0 1rem; }
  .providers { display: grid; gap: .5rem; }
  .provider { display: block; padding: .6rem; text-align: center; border: 1px solid #c8c8d0; border-radius: 6px; color: inherit; text-decoration: none; }
  .links { margin: 1rem 0 0; font-size: .9rem; text-align: center; }
  .links a, p a { color: inherit; }
  .or { text-align: center; color: #888; margin: 1rem 0; font-size: .9rem; }
  @media (prefers-color-scheme: dark) { body { background: #16161a; color: #ececf1; } main { background: #222228; } input { background: #16161a; color: inherit; border-color: #444; } }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

export interface SignInPageOptions {
  error?: string;
  login?: string;
  /** External providers to offer, each a button. */
  providers?: { id: string; name: string }[];
}

export function signInPage(
  uid: string,
  options: SignInPageOptions = {},
): string {
  const providers = (options.providers ?? [])
    .map(
      (provider) =>
        `<a class="provider" href="/interaction/${escape(uid)}/upstream/${encodeURIComponent(provider.id)}">Sign in with ${escape(provider.name)}</a>`,
    )
    .join('\n');

  return page(
    'Sign in',
    `<h1>Sign in to Aether-os</h1>
${options.error ? `<p class="error" role="alert">${escape(options.error)}</p>` : ''}
${providers ? `<nav class="providers">${providers}</nav><p class="or">or</p>` : ''}
<form method="post" action="/interaction/${escape(uid)}/login">
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <button type="submit">Sign in</button>
</form>
<p class="links"><a href="/account/forgot-password?return=${encodeURIComponent(`/interaction/${uid}`)}">Forgot your password?</a> · <a href="/account/verify-email?return=${encodeURIComponent(`/interaction/${uid}`)}">Verify your email address</a></p>`,
  );
}

export function errorPage(message: string): string {
  return page(
    'Something went wrong',
    `<h1>Something went wrong</h1><p class="error">${escape(message)}</p>`,
  );
}

/**
 * Confirms signing out (RP-initiated logout). `form` is oidc-provider's
 * hidden form with its anti-forgery token; the buttons submit it. Asking
 * first means another site can't sign people out with a link.
 */
export function signOutPage(form: string): string {
  return page(
    'Sign out',
    `<h1>Sign out of Aether-os?</h1>
${form}
<button type="submit" form="op.logoutForm" name="logout" value="yes" autofocus>Sign out</button>
<button type="submit" form="op.logoutForm" class="secondary">Stay signed in</button>`,
  );
}

/** After signing out, when the application didn't ask to be sent back. */
export function signedOutPage(): string {
  return page(
    'Signed out',
    '<h1>You are signed out</h1><p>You can close this window.</p>',
  );
}

/** The root account's sign-in (`/setup`; CLAUDE.md, Root account). */
export function setupSignInPage(options: { error?: string } = {}): string {
  return page(
    'Set up',
    `<h1>Set up Aether-os</h1>
<p>Sign in with the root account to create your own.</p>
${options.error ? `<p class="error" role="alert">${escape(options.error)}</p>` : ''}
<form method="post" action="/setup/login">
  <label>Root login<input name="login" autocomplete="username" required></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <button type="submit">Sign in</button>
</form>`,
  );
}

export interface SetupPageOptions {
  csrf: string;
  /** Whether anyone can sign in as themselves yet. */
  hasUsers: boolean;
  error?: string;
  /** What was just done. */
  notice?: string;
  values?: { displayName?: string; email?: string; login?: string };
}

/** Signed in as root: create your own account, then disable the root account. */
export function setupPage(options: SetupPageOptions): string {
  const csrf = `<input type="hidden" name="csrf" value="${escape(options.csrf)}">`;
  const values = options.values ?? {};
  return page(
    'Set up',
    `<h1>Set up Aether-os</h1>
${options.error ? `<p class="error" role="alert">${escape(options.error)}</p>` : ''}
${options.notice ? `<p role="status">${escape(options.notice)}</p>` : ''}
<h2>1. Create your own account</h2>
<form method="post" action="/setup/users">
  ${csrf}
  <label>Your name<input name="displayName" autocomplete="name" required maxlength="200" value="${escape(values.displayName ?? '')}"></label>
  <label>Email address<input name="email" type="email" autocomplete="email" value="${escape(values.email ?? '')}"></label>
  <label>Login<input name="login" autocomplete="username" required value="${escape(values.login ?? '')}"></label>
  <label>Password<input name="password" type="password" autocomplete="new-password" required minlength="12"></label>
  <button type="submit">Create the account</button>
</form>
<h2>2. Disable the root account</h2>
${
  options.hasUsers
    ? `<p>Then sign in with your own account and create your organization.</p>
<form method="post" action="/setup/disable">
  ${csrf}
  <button type="submit">Disable the root account</button>
</form>`
    : '<p>Once someone has an account of their own.</p>'
}
<form method="post" action="/setup/logout">
  ${csrf}
  <button class="secondary" type="submit">Sign out</button>
</form>`,
  );
}

/** `/setup` without a root account to sign in with. */
export function setupClosedPage(message: string): string {
  return page(
    'Set up',
    `<h1>Set up Aether-os</h1>
<p>${escape(message)}</p>`,
  );
}

/**
 * Where an account page may send people back to: only the sign-in page of
 * an interaction (`/interaction/<uid>`), never anywhere else (no open
 * redirects). Null otherwise.
 */
export function safeReturnPath(value: unknown): string | null {
  return typeof value === 'string' &&
    /^\/interaction\/[A-Za-z0-9_-]{1,128}$/.test(value)
    ? value
    : null;
}

function returnField(returnTo: string | null): string {
  return returnTo
    ? `<input type="hidden" name="return" value="${escape(returnTo)}">`
    : '';
}

function backLink(returnTo: string | null, label = 'Back to sign-in'): string {
  return returnTo
    ? `<p class="links"><a href="${escape(returnTo)}">${escape(label)}</a></p>`
    : '';
}

function errorLine(error?: string): string {
  return error ? `<p class="error" role="alert">${escape(error)}</p>` : '';
}

/** Asks for a login to email a password reset link for. */
export function forgotPasswordPage(options: {
  error?: string;
  login?: string;
  returnTo: string | null;
}): string {
  return page(
    'Reset your password',
    `<h1>Reset your password</h1>
${errorLine(options.error)}
<p>Enter your login. If it has an account with an email address, we&apos;ll email you a link to choose a new password.</p>
<form method="post" action="/account/forgot-password">
  ${returnField(options.returnTo)}
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <button type="submit">Email me a link</button>
</form>
${backLink(options.returnTo)}`,
  );
}

/** Asks for a login to email a link verifying its account's address to. */
export function verifyEmailRequestPage(options: {
  error?: string;
  login?: string;
  returnTo: string | null;
}): string {
  return page(
    'Verify your email address',
    `<h1>Verify your email address</h1>
${errorLine(options.error)}
<p>Enter your login. If its account&apos;s email address isn&apos;t verified yet, we&apos;ll email it a link. Invitations to organizations wait until it is.</p>
<form method="post" action="/account/verify-email">
  ${returnField(options.returnTo)}
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <button type="submit">Email me a link</button>
</form>
${backLink(options.returnTo)}`,
  );
}

/** What a request for a link says, whether or not the login exists. */
export function emailRequestedPage(
  what: 'reset' | 'verify',
  returnTo: string | null,
): string {
  return page(
    'Check your email',
    `<h1>Check your email</h1>
<p>${
      what === 'reset'
        ? 'If that login has an account with an email address, a link to reset its password is on its way. It works once, for a short while.'
        : "If that login has an account whose email address isn't verified yet, a link to verify it is on its way."
    }</p>
${backLink(returnTo)}`,
  );
}

/** Chooses a new password with a reset link (its token in a hidden field). */
export function resetPasswordPage(options: {
  token: string;
  error?: string;
}): string {
  return page(
    'Choose a new password',
    `<h1>Choose a new password</h1>
${errorLine(options.error)}
<form method="post" action="/account/reset-password">
  <input type="hidden" name="token" value="${escape(options.token)}">
  <label>New password <small>(at least 12 characters)</small><input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label>
  <label>The same again<input name="confirm" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label>
  <button type="submit">Set the password</button>
</form>`,
  );
}

/**
 * Confirms verifying an address: opening the link only shows this page,
 * the button does it (mail scanners open links on their own).
 */
export function verifyEmailConfirmPage(token: string): string {
  return page(
    'Verify your email address',
    `<h1>Verify your email address</h1>
<p>Confirm that this email address is yours.</p>
<form method="post" action="/account/verify-email/confirm">
  <input type="hidden" name="token" value="${escape(token)}">
  <button type="submit">Verify it</button>
</form>`,
  );
}

/** A plain page with a title and a sentence (done, or the link didn't work). */
export function accountMessagePage(
  title: string,
  message: string,
  link?: { href: string; label: string },
): string {
  return page(
    title,
    `<h1>${escape(title)}</h1>
<p>${escape(message)}</p>
${link ? `<p class="links"><a href="${escape(link.href)}">${escape(link.label)}</a></p>` : ''}`,
  );
}

/**
 * Erasing one's own account (`docs/deletion.md`): the login and password
 * again (a fresh sign-in) and the account's email address typed to confirm.
 * For password accounts; people who sign in only through another provider
 * ask the platform's operator.
 */
export function deleteAccountPage(
  options: { error?: string; login?: string } = {},
): string {
  return page(
    'Delete your account',
    `<h1>Delete your account</h1>
${errorLine(options.error)}
<p>This signs you out everywhere and erases your account: your name, email address and sign-ins. What you did in organizations stays theirs and shows as a deleted user. It can&apos;t be undone.</p>
<p>If you&apos;re an organization&apos;s only owner, give it another owner or delete it first.</p>
<form method="post" action="/account/delete">
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <label>Your account&apos;s email address, to confirm<input name="confirm" type="email" autocomplete="off" required></label>
  <button type="submit">Delete my account</button>
</form>
<p class="links">Signed in with another provider? Ask your platform&apos;s operator to delete your account.</p>`,
  );
}
