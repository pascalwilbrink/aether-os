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
  .hint { color: #666; font-size: .9rem; }
  .factors { list-style: none; padding: 0; margin: 0 0 1rem; }
  .factors li { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .5rem 0; border-bottom: 1px solid #e3e3e8; }
  .factors form button { width: auto; padding: .35rem .7rem; }
  .qr { display: block; width: 12rem; margin: 0 auto 1rem; background: #fff; padding: .5rem; border-radius: 6px; }
  code, .codes { font-family: ui-monospace, monospace; }
  .secret { word-break: break-all; font-size: .9rem; }
  .codes { columns: 2; padding: 0; list-style: none; margin: 0 0 1rem; }
  h2 { font-size: 1rem; margin: 1.5rem 0 .5rem; }
  @media (prefers-color-scheme: dark) { body { background: #16161a; color: #ececf1; } main { background: #222228; } input { background: #16161a; color: inherit; border-color: #444; } }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

export interface SignInPageOptions {
  error?: string;
  login?: string;
  /** Why the person is asked again (`role="status"`). */
  notice?: string;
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
${options.notice ? `<p role="status">${escape(options.notice)}</p>` : ''}
${providers ? `<nav class="providers">${providers}</nav><p class="or">or</p>` : ''}
<form method="post" action="/interaction/${escape(uid)}/login">
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <button type="submit">Sign in</button>
</form>
<p class="links"><a href="/interaction/${escape(uid)}/passkey">Sign in with a passkey</a></p>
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
  <label>Code from your authenticator app <small>(if you use one)</small><input name="code" autocomplete="one-time-code" maxlength="32"></label>
  <button type="submit">Delete my account</button>
</form>
<p class="links">Signed in with another provider? Ask your platform&apos;s operator to delete your account.</p>`,
  );
}

/**
 * After the password, for an account with a second factor
 * (`docs/mfa.md`, Signing in): a code from an authenticator app, or a
 * recovery code.
 */
/** A passkey offered on a page: WebAuthn's options and the ID of their challenge. */
export interface PasskeyOffer {
  options: unknown;
  challengeId: string;
}

export interface SecondFactorPageOptions {
  error?: string;
  /** The person's passkeys, when they have any. */
  passkey?: PasskeyOffer | null;
}

export function secondFactorPage(
  uid: string,
  options: SecondFactorPageOptions = {},
): string {
  const action = `/interaction/${escape(uid)}/second-factor`;
  return page(
    "Confirm it's you",
    `<h1>Confirm it&apos;s you</h1>
${errorLine(options.error)}
${passkeyForm(action, options.passkey, 'get')}
<p>Enter the 6-digit code from your authenticator app${options.passkey ? ', if you have one' : ''}.</p>
<form method="post" action="${action}">
  <label>Code<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required maxlength="32"${options.passkey ? '' : ' autofocus'}></label>
  <button type="submit">Continue</button>
</form>
<p class="hint">Lost your phone or key? Enter one of your recovery codes instead.</p>
<p class="links"><a href="/interaction/${escape(uid)}/restart">Sign in as someone else</a></p>`,
  );
}

/**
 * A form that answers a WebAuthn ceremony and posts the result as
 * `credential` (JSON) with `challengeId` (and `extra`'s fields): the options
 * in a JSON script element, a few lines of script calling
 * `navigator.credentials` (`get` to sign in, `create` to add one). Without
 * script or WebAuthn, it says so and the form stays put.
 */
function passkeyForm(
  action: string,
  offer: PasskeyOffer | null | undefined,
  mode: 'get' | 'create',
  extra = '',
  label = 'Use a passkey or security key',
): string {
  if (!offer) return '';
  const json = JSON.stringify(offer.options).replace(/</g, '\\u003c');
  return `<form method="post" action="${action}" id="passkey-form">
  ${extra}
  <input type="hidden" name="challengeId" value="${escape(offer.challengeId)}">
  <input type="hidden" name="credential" value="">
  <button type="submit">${escape(label)}</button>
  <p class="hint" id="passkey-status" role="status"></p>
</form>
<script type="application/json" id="passkey-options">${json}</script>
<script>${passkeyScript(mode)}</script>
${mode === 'get' ? '<p class="or">or</p>' : ''}`;
}

/** The script of `passkeyForm`: base64url in and out, as `@simplewebauthn/server` expects. */
function passkeyScript(mode: 'get' | 'create'): string {
  return `(() => {
  const form = document.getElementById('passkey-form');
  const status = document.getElementById('passkey-status');
  const options = JSON.parse(document.getElementById('passkey-options').textContent);
  const bytes = (text) => { const b = text.replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(b + '==='.slice((b.length + 3) % 4)), (c) => c.charCodeAt(0)); };
  const text = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  const ids = (list) => (list || []).map((item) => ({ ...item, id: bytes(item.id) }));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!window.PublicKeyCredential) { status.textContent = "This browser can't use passkeys."; return; }
    status.textContent = '';
    try {
      const credential = ${
        mode === 'create'
          ? `await navigator.credentials.create({ publicKey: { ...options, challenge: bytes(options.challenge), user: { ...options.user, id: bytes(options.user.id) }, excludeCredentials: ids(options.excludeCredentials) } })`
          : `await navigator.credentials.get({ publicKey: { ...options, challenge: bytes(options.challenge), allowCredentials: ids(options.allowCredentials) } })`
      };
      const r = credential.response;
      const response = ${
        mode === 'create'
          ? `{ clientDataJSON: text(r.clientDataJSON), attestationObject: text(r.attestationObject), transports: r.getTransports ? r.getTransports() : [] }`
          : `{ clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.authenticatorData), signature: text(r.signature), userHandle: r.userHandle ? text(r.userHandle) : undefined }`
      };
      form.elements.credential.value = JSON.stringify({ id: credential.id, rawId: text(credential.rawId), type: credential.type, response, clientExtensionResults: credential.getClientExtensionResults(), authenticatorAttachment: credential.authenticatorAttachment || undefined });
      form.submit();
    } catch (error) {
      status.textContent = 'No passkey was used' + (error && error.name === 'NotAllowedError' ? ' (cancelled, or none of yours is on this device).' : ': ' + (error && error.message ? error.message : error));
    }
  });
})();`;
}

/** A factor as the Security page lists it. */
export interface SecurityFactor {
  id: string;
  kind: 'totp' | 'webauthn';
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  backedUp: boolean | null;
}

/** What kind of factor it is, as the Security page says it. */
export function factorKindLabel(
  factor: Pick<SecurityFactor, 'kind' | 'backedUp'>,
): string {
  if (factor.kind === 'totp') return 'Authenticator app';
  return factor.backedUp
    ? 'Passkey (synced)'
    : 'Security key or device passkey';
}

function csrfField(csrf: string): string {
  return `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
}

const day = (iso: string) => iso.slice(0, 10);

/** The Security page's sign-in: login and password (`/account/security`). */
export function securitySignInPage(
  options: { error?: string; login?: string; notice?: string } = {},
): string {
  return page(
    'Security',
    `<h1>Your sign-in&apos;s security</h1>
${errorLine(options.error)}
${options.notice ? `<p role="status">${escape(options.notice)}</p>` : ''}
<p>Sign in to add or remove an authenticator app and to manage your recovery codes.</p>
<form method="post" action="/account/security/login">
  <label>Email or login<input name="login" autocomplete="username" required value="${escape(options.login ?? '')}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <button type="submit">Sign in</button>
</form>
<p class="links">Signed in with another provider? Its own settings protect your account.</p>`,
  );
}

/** The Security page's second step, for an account with a factor. */
export function securityCodePage(options: {
  csrf: string;
  error?: string;
  passkey?: PasskeyOffer | null;
}): string {
  return page(
    'Security',
    `<h1>Confirm it&apos;s you</h1>
${errorLine(options.error)}
${passkeyForm('/account/security/second-factor', options.passkey, 'get', csrfField(options.csrf))}
<p>Enter the 6-digit code from your authenticator app, or one of your recovery codes.</p>
<form method="post" action="/account/security/second-factor">
  ${csrfField(options.csrf)}
  <label>Code<input name="code" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" required maxlength="32" autofocus></label>
  <button type="submit">Continue</button>
</form>`,
  );
}

export interface SecurityPageOptions {
  csrf: string;
  displayName: string;
  factors: SecurityFactor[];
  recoveryCodesLeft: number;
  error?: string;
  notice?: string;
}

/** Signed in: the person's factors, adding one, recovery codes. */
export function securityPage(options: SecurityPageOptions): string {
  const csrf = csrfField(options.csrf);
  const factors = options.factors
    .map(
      (
        factor,
      ) => `<li><span><strong>${escape(factor.name)}</strong><br><small class="hint">${factorKindLabel(factor)} · added ${day(factor.createdAt)}${factor.lastUsedAt ? ` · last used ${day(factor.lastUsedAt)}` : ''}</small></span>
  <form method="post" action="/account/security/factors/${escape(factor.id)}/remove">${csrf}<button type="submit" class="secondary">Remove</button></form></li>`,
    )
    .join('\n');
  const enabled = options.factors.length > 0;
  return page(
    'Security',
    `<h1>Your sign-in&apos;s security</h1>
<p class="hint">Signed in as ${escape(options.displayName)}.</p>
${errorLine(options.error)}
${options.notice ? `<p role="status">${escape(options.notice)}</p>` : ''}
<h2>Two-step sign-in</h2>
${
  enabled
    ? `<p>On: signing in asks for one of these after your password.</p>
<ul class="factors">${factors}</ul>`
    : '<p>Off: signing in asks for your password only. Add an authenticator app (Google Authenticator, 1Password, Authy, …), a passkey or a security key to be asked for it too.</p>'
}
<form method="post" action="/account/security/totp">
  ${csrf}
  <label>Name it<input name="name" required maxlength="64" placeholder="Phone" value="${enabled ? '' : 'Phone'}"></label>
  <button type="submit">Add an authenticator app</button>
</form>
<form method="post" action="/account/security/passkeys">
  ${csrf}
  <label>Name it<input name="name" required maxlength="64" placeholder="Laptop, or YubiKey"></label>
  <button type="submit" class="secondary">Add a passkey or security key</button>
</form>
${
  enabled
    ? `<h2>Recovery codes</h2>
<p>${options.recoveryCodesLeft} of 10 left. Each signs you in once if you lose your app or key.</p>
<form method="post" action="/account/security/recovery-codes">
  ${csrf}
  <button type="submit" class="secondary">Make new recovery codes</button>
</form>`
    : ''
}
<form method="post" action="/account/security/logout">
  ${csrf}
  <button type="submit" class="secondary">Sign out</button>
</form>
<p class="links"><a href="/account/delete">Delete your account</a></p>`,
  );
}

/**
 * Adding an authenticator app: the QR code (an inline SVG), the secret, and
 * a code to confirm it; on the Security page (`csrf`) or, with `action` and
 * `cancel`, while signing in.
 */
export function totpSetupPage(options: {
  csrf?: string;
  factorId: string;
  name: string;
  secret: string;
  qrSvg: string;
  error?: string;
  action?: string;
  cancel?: string;
}): string {
  return page(
    'Add an authenticator app',
    `<h1>Add &quot;${escape(options.name)}&quot;</h1>
${errorLine(options.error)}
<p>Scan this with your authenticator app, or type the key into it.</p>
<div class="qr" role="img" aria-label="QR code of the key">${options.qrSvg}</div>
<p class="secret">Key: <code>${escape(options.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
<form method="post" action="${escape(options.action ?? `/account/security/totp/${options.factorId}/confirm`)}">
  ${options.csrf ? csrfField(options.csrf) : ''}
  <label>The 6-digit code it shows<input name="code" autocomplete="one-time-code" inputmode="numeric" required maxlength="16" autofocus></label>
  <button type="submit">Confirm</button>
</form>
<p class="links"><a href="${escape(options.cancel ?? '/account/security')}">Cancel</a></p>`,
  );
}

/** New recovery codes, shown once. */
export function recoveryCodesPage(
  codes: readonly string[],
  intro: string,
  /** While signing in: a button going on (else a link to the Security page). */
  next?: string,
): string {
  return page(
    'Recovery codes',
    `<h1>Your recovery codes</h1>
<p>${escape(intro)}</p>
<p><strong>Keep them somewhere safe: this is the only time they&apos;re shown.</strong> Each works once, instead of your app or key.</p>
<ul class="codes">${codes.map((code) => `<li>${escape(code)}</li>`).join('')}</ul>
${
  next
    ? `<form method="post" action="${escape(next)}"><button type="submit">I&apos;ve saved them, continue</button></form>`
    : '<p class="links"><a href="/account/security">I&apos;ve saved them</a></p>'
}`,
  );
}

/** Adding a passkey or security key: the browser asks for it when the button is pressed. */
export function passkeySetupPage(options: {
  csrf: string;
  name: string;
  offer: PasskeyOffer;
  error?: string;
}): string {
  return page(
    'Add a passkey',
    `<h1>Add &quot;${escape(options.name)}&quot;</h1>
${errorLine(options.error)}
<p>Your browser will ask where to keep the passkey: this device, your phone, a password manager, or a security key you plug in or tap.</p>
${passkeyForm(
  '/account/security/passkeys/confirm',
  options.offer,
  'create',
  `${csrfField(options.csrf)}<input type="hidden" name="name" value="${escape(options.name)}">`,
  'Create the passkey',
)}
<p class="links"><a href="/account/security">Cancel</a></p>`,
  );
}

/**
 * Signing in needs a second factor the person hasn't got (`docs/mfa.md`,
 * Requiring it): set one up now, a passkey or security key (the browser's
 * prompt) or an authenticator app.
 */
export function mfaSetupPage(
  uid: string,
  options: { passkey?: PasskeyOffer | null; error?: string } = {},
): string {
  const base = `/interaction/${escape(uid)}`;
  return page(
    'Set up two-step sign-in',
    `<h1>Set up two-step sign-in</h1>
${errorLine(options.error)}
<p>Signing in here needs a second step after your password: a passkey, a security key, or a code from an authenticator app. Set one up to go on; you&apos;ll use it every time you sign in.</p>
${passkeyForm(`${base}/setup/passkey`, options.passkey, 'create', '', 'Use a passkey or security key')}
${options.passkey ? '<p class="or">or</p>' : ''}
<form method="post" action="${base}/setup/totp">
  <button type="submit" class="secondary">Use an authenticator app</button>
</form>
<p class="links"><a href="${base}/restart">Sign in as someone else</a></p>`,
  );
}

/** A factor set up while signing in, its recovery codes shown already: go on. */
/**
 * Signing in with a passkey alone (`docs/mfa.md`, step 6): no login, the
 * browser offers the passkeys it keeps for Aether-os, and the one chosen
 * signs its account in, the device checking it's them (a PIN or
 * biometrics).
 */
export function passkeySignInPage(
  uid: string,
  options: { passkey: PasskeyOffer; error?: string },
): string {
  return page(
    'Sign in with a passkey',
    `<h1>Sign in with a passkey</h1>
${errorLine(options.error)}
<p>Use a passkey you added to your account. Your device asks you to confirm it&apos;s you.</p>
${passkeyForm(`/interaction/${escape(uid)}/passkey`, options.passkey, 'get', '', 'Use a passkey')}
<p class="links"><a href="/interaction/${escape(uid)}">Sign in with a password instead</a></p>`,
  );
}

export function factorAddedPage(uid: string): string {
  return page(
    'Two-step sign-in is on',
    `<h1>Two-step sign-in is on</h1>
<p>You&apos;ll use it every time you sign in. Your recovery codes were shown once; if you didn&apos;t save them, make new ones on your Security page.</p>
<form method="post" action="/interaction/${escape(uid)}/setup/done"><button type="submit">Continue</button></form>`,
  );
}
