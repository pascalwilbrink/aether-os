# Multi-factor authentication

**Status:** design (2026-12-27); steps 1 to 5 built (Build order: authenticator apps and recovery codes for password users, the second-factor page, the Security page, emails, rate limits, the operator's reset, `mfaEnabled`; then `auth_time` and `amr` on tokens and the fresh sign-in; then passkeys and security keys; then organizations requiring it; then external providers' own second factors), with the changes noted under Managing factors, Storage and Fresh sign-in. It answers **multi-factor authentication** in `missing.md` (section 2), and gives `deletion.md` the fresh sign-in it waits for (`auth_time`).

Pistis is the only token issuer (`identity.md`), and its own password is the only credential it checks itself. A stolen or guessed password is today a whole account: every organization the person belongs to, as whatever role they hold there. This adds a second factor to Pistis's own sign-in, lets organizations require it, and puts when and how a person signed in on their tokens so services can ask for a recent, strong sign-in before what can't be undone.

## Decisions (proposed)

| | Proposal |
|---|---|
| **Factors** | **Authenticator apps** (TOTP, RFC 6238) and **passkeys / security keys** (WebAuthn) as second factors, with **recovery codes** for when both are lost. No SMS and no emailed codes: SIM swaps, and an email inbox is what a password reset already trusts. |
| **Whose sign-ins** | Pistis's own password sign-ins. An external provider (Entra ID, Auth0, Google) does its own MFA: Pistis reads what the provider says it did (`amr`), or, for a provider configured not to be trusted for it, asks for Pistis's own second factor after it (below). |
| **Optional, then required** | A person can turn it on for themselves. An organization's owners can require it, of everyone or of its owners and admins (a Polis setting, like `requireVerifiedEmail`); the operator can require it platform-wide. |
| **Where** | Everything happens on Pistis's own pages: the sign-in page asks for the second factor, and a new **Security** page (`/account/security`) adds and removes factors. Iris and Atlas only link to it; they never see a factor. |
| **On the token** | `auth_time` (when the person last proved who they are) and `amr` (how: `pwd`, `otp`, `hwk`, `swk`, `fed`, `mfa`) on user access tokens. |
| **Fresh sign-in** | Krepis's `@RequireRecentSignIn(seconds)` refuses an older `auth_time` with `401 REAUTHENTICATION_REQUIRED`; the web apps send the person back through Pistis with `max_age`, then retry. Deleting an organization and erasing an account use it first. |
| **Recovery** | Ten single-use recovery codes, shown once. Without them, only the operator resets a person's factors (`platform:manage`), never an organization's admins: an account belongs to its person, not to one organization. |

## Factors

### Authenticator apps (TOTP)

- RFC 6238 with the parameters every app supports: SHA-1, 6 digits, 30-second steps. A code is accepted for the current step and one on each side (clock drift), and **never twice**: the factor keeps the last step used, and a code for that step or an earlier one is refused.
- **Adding one:** Pistis makes a 160-bit secret, shows it as a QR code (`otpauth://totp/Aether-os:<login>?secret=…&issuer=Aether-os`) and as text, and keeps it only once the person enters a code it produces. A secret not confirmed within 10 minutes is dropped.
- **Kept encrypted:** unlike a password, Pistis needs the secret itself to check a code. It's encrypted with AES-256-GCM under `MFA_ENCRYPTION_KEYS` (a list like `PISTIS_COOKIE_KEYS`: the first encrypts, each stored secret names the key that encrypted it, so keys rotate), loaded from OpenBao like the services' other configuration secrets (Krepis's `loadOwnSecrets`). A copy of Pistis's database alone doesn't give anyone the secrets.
- Implemented with `node:crypto` (HMAC and the RFC's truncation, a few lines, tested against the RFC's vectors), no library.

### Passkeys and security keys (WebAuthn)

- WebAuthn's registration and authentication ceremonies, with `@simplewebauthn/server`. The relying party is Pistis's host (the issuer's), so credentials work wherever Pistis's pages are, for every app that signs in through it.
- `userVerification: preferred`, attestation `none` (Pistis doesn't restrict which authenticators; an organization that must is an open question). Pistis keeps the credential ID, public key, sign count, transports, the authenticator's AAGUID and whether it's backed up (synced passkeys); a sign count going backwards refuses the credential.
- `amr`: `hwk` for a credential that isn't backed up (a security key), `swk` for a synced passkey.
- **Built (step 3):** `PasskeysService` (`@pistis/users`) runs the ceremonies; the relying party is the issuer's origin and host name (`webauthnParty`), named "Aether-os". Credentials are `user_factors` rows of kind `webauthn` (migration `WebAuthnFactors`: `credential_id` unique, `public_key`, `sign_count`, `transports`, `aaguid`, `backed_up`), confirmed when registered; the authenticator is asked to keep one per account (the user's ID as WebAuthn's user handle, the user's own credentials excluded) and residentKey `preferred`, so a passkey can sign in alone later. Each page gets a challenge of its own (`WebAuthnChallenges`, `oidc_payloads` kind `WebAuthnChallenge`, 5 minutes, for one user and one purpose, taken once whatever the answer), embedded with the options as JSON in the page; a few lines of inline script call `navigator.credentials` and post the answer as `credential` (JSON) with the challenge's ID. The counter is updated with a conditional update (0 stays allowed for authenticators that keep none, as synced passkeys do), so a clone or two answers at once can't both win. A wrong passkey counts like a wrong code. Offered on the sign-in's second-factor page, the Security page's own sign-in, and added on the Security page (named; the first factor shows the recovery codes). The operator's list has `backedUp`. Tests: Pistis's `mfa.e2e-spec.ts` with a software authenticator (`test/soft-authenticator.ts`: ES256, `none` attestation), and the page's script checked once by hand in Chromium with a virtual authenticator (in the browser suite since step 6).
- **A second factor first.** Signing in with a passkey alone (no password) is a later step (Build order): it changes the sign-in page and account recovery more than this design wants to at once.
- **Built (step 6): a passkey alone.** The sign-in page links "Sign in with a passkey" (`GET /interaction/:uid/passkey`, `PasskeySignInController`): no login, options with no credentials listed (the authenticator offers the passkeys it keeps for Pistis) and user verification `required`, the challenge kept for the interaction (not a user) and taken once. `POST /interaction/:uid/passkey` finds the credential by its ID, checks its user handle names that factor's account, verifies the signature with user verification required and moves the counter, refuses a disabled account, then finishes with `amr` `hwk mfa` or `swk mfa` (no `pwd`: the device's PIN or biometrics are the second factor), which meets any organization's `requireMfa`. Failures count against the address limit (`RateLimits.addressFailed`), not a login (there's none), and aren't recorded as `sign-in.failed` (no account is known); `sign-in.succeeded` has `method: passkey`. The password stays: this is another way in (open question 1). Tests: Pistis's `mfa.e2e-spec.ts` (the sign-in, a challenge used once and only in its interaction, user verification required, a forged user handle, a disabled account) and the browser suite's `second-factors.pw.ts` (an app and a passkey added on the Security page, Atlas signed in to with the password and a TOTP computed in the test, then with the passkey alone in Chromium's virtual authenticator).

### Recovery codes

- Ten codes of 10 characters (base32, no ambiguous letters), made when the first factor is added, shown once, made again on request (the old ones then stop working). Only their SHA-256 is kept (they're random enough that a slow hash adds nothing), with when each was used.
- Using one signs the person in (`amr` `pwd` and `mfa`, no `otp`/`hwk`) and emails them that it was used and how many are left.

## Signing in

The sign-in page (`GET /interaction/:uid`, `pages.ts`) stays one page per step, plain server-rendered HTML.

1. **Password**, as today (`POST /interaction/:uid/login`), rate-limited as today.
2. If the account has a factor, or this sign-in needs one (Requiring it, below), the password's success doesn't finish the interaction. Pistis keeps a **pending sign-in** (`oidc_payloads`, kind `MfaChallenge`, keyed by the interaction's `uid`, 5 minutes, used once: the user, the first factor, when the password was checked) and shows the **second-factor page**: a code box (an app's code or a recovery code) and "Use a passkey or security key" when the person has one (the WebAuthn options embedded in the page, answered by a few lines of script posting the assertion). `POST /interaction/:uid/second-factor`.
3. Only then `interactionFinished` with `login: { accountId, amr, acr }` (`acr` `urn:aether-os:mfa` when a second factor was used; else none). oidc-provider records `amr`, `acr` and the time on the session.
4. **Must add one:** when this sign-in needs a second factor (an organization requires it) and the person has none, the page that follows the password is **setting one up** (an app's QR code, or a passkey), within the same interaction and pending sign-in; once it's confirmed, the recovery codes are shown, then the interaction finishes. Nobody is left with a password they can sign in with but no way to get the token they asked for.
5. **Rate limits:** second-factor failures count per user and per address, like password failures (`SIGN_IN_FAILURES_PER_LOGIN`'s window and its own limit, `SECOND_FACTOR_FAILURES_PER_USER`, 5): past it the pending sign-in ends and the person starts again with the password, which counts as before. A successful second factor clears the count.
6. **Audit:** `sign-in.succeeded` and `sign-in.failed` (`audit.md`) gain `amr` and the reason `invalid_second_factor`; nothing about the factor itself.

**Password reset doesn't skip it.** A reset (an emailed link, `pistis/CLAUDE.md`) only sets a new password; the next sign-in still asks for the second factor. A person who has lost both their password and their factors uses a recovery code after resetting, or asks the operator.

**The existing session.** oidc-provider keeps a session cookie; a person signed in with a password alone who now needs a second factor (an organization they switch to requires it, or a client asks with `max_age`) is asked for it on the sign-in page (`prompt=login`), and the session's `amr` and time are updated.

### External providers

- An upstream ID token's `amr` and `acr` are read when present. A provider is configured with how much to trust them (`PISTIS_UPSTREAM_PROVIDERS`, a new `secondFactor` per provider):
  - `provider` (the default): the provider's own MFA counts when its `amr` says so (`mfa`, `otp`, `hwk`, `swk`, `sms`…, or Entra ID's `acr`/`amr` values); Pistis's token says `fed` plus `mfa` then. Pistis can ask the provider for it (`acr_values`, where the provider honours it).
  - `pistis`: the provider's answer is a first factor, and Pistis asks for its own second factor after it, as after a password.
- A person can't add Pistis factors while they only sign in through providers trusted with `provider`: their factors are the provider's business. Open question 3.
- **Built (step 5):** each provider in `PISTIS_UPSTREAM_PROVIDERS` takes `secondFactor` (`provider`, the default, or `pistis`), `acrValues` (sent as `acr_values` on every sign-in there, to ask for its second factor) and `mfaAcrValues` (the `acr` values meaning one was used; by default OpenID's PAPE `multi-factor` and `multi-factor-physical`). The provider's ID token counts (`upstreamUsedMfa`) when its `amr` has `mfa`, or methods of two kinds (something known: `pwd`, `pin`, `kba`; held: `otp`, `hwk`, `swk`, `sms`, `tel`, `sc`; one is: `fpt`, `face`, `iris`, `retina`, `vbm`), or its `acr` is one of `mfaAcrValues`. Pistis records `fed`, plus `mfa` (and `acr` `urn:aether-os:mfa`) when it counted; the provider's own methods aren't copied. With `pistis` the provider's answer is a first factor: a person with a Pistis factor always gives it after the provider, like after a password.
  - **Open question 3, as built:** a provider trusted with `provider` that didn't use a second factor where one is required doesn't lock its people out: they give Pistis's own factor after it, or set one up, as in step 4 (`fed otp mfa`, `fed hwk mfa`…). Asking the provider (`acrValues`) keeps that rare. Turning it around (refusing them, leaving it wholly to the provider) stays possible later as a third value.
  - Tests: `upstream.e2e-spec.ts` (the fake provider's `amr` and `acr`, `acme` with `acrValues`, `acme-strict` with `pistis`), `upstream-amr.spec.ts`.

## On the token

User access tokens (not service accounts', task, automation or service tokens) get two standard claims:

```jsonc
{
  "auth_time": 1798400000,            // when the person last signed in with their factors (seconds)
  "amr": ["pwd", "otp", "mfa"],       // RFC 8176 values: how
  // … as today
}
```

- Refreshing keeps the grant's `auth_time` and `amr`: a refresh is not a sign-in.
- **Session tokens** (`interaction.md`) copy them from the person's token they're exchanged from; tokens with `act` never satisfy a fresh sign-in check (a service acting for the person isn't the person proving who they are).
- Krepis's `Principal` gains `authTime` and `amr` (null for tokens without them).

## Fresh sign-in (step-up)

- **Krepis:** `@RequireRecentSignIn(seconds, { mfa? })` on a route: a user token whose `auth_time` is older, or without `mfa` in `amr` when asked for, is refused `401` with problem details `REAUTHENTICATION_REQUIRED` and `maxAge` (and `mfa`). People only; service and service account tokens are refused `403` as people-only permissions are today.
- **The web apps** (`@aether-os/sign-in`): `/auth/reauthenticate?returnTo=&maxAge=` sends the person through Pistis with `max_age` (and `acr_values=urn:aether-os:mfa` when asked), which asks for their password and second factor again however recent the session, then back to `returnTo`. A Server Function that gets `REAUTHENTICATION_REQUIRED` returns it to its form, which shows "Confirm it's you" linking there; the person then submits again. Nothing is retried for them.
- **First uses** (5 minutes, with a second factor when the person has one):
  - Polis's `POST …/organizations/{id}/delete` (`deletion.md`: replaces the reason for `confirmSlug`, which stays as a guard against the wrong organization);
  - erasing an account (Pistis's `/account/delete` asks for the second factor on its own form today: the password it already asks for, and the code);
  - removing a factor, regenerating recovery codes and turning MFA off (Pistis's own pages, below).
- **Built (step 2):** Pistis puts `auth_time` and `amr` on a person's access tokens (`extraTokenClaims`, from the authorization code or refresh token, which keep the sign-in's; `pwd`, or `pwd otp mfa` / `pwd mfa` after a second factor; nothing yet for external providers) and copies them onto session tokens, whose `act` keeps them from counting as fresh. Krepis's `Principal` has `authTime` and `amr` (users only); `@RequireRecentSignIn(seconds, { mfa })` and `checkRecentSignIn` answer `401 REAUTHENTICATION_REQUIRED` with `maxAge` and `mfa`, `403` for anything not a person acting for themselves. Polis's delete uses `@RequireRecentSignIn(300)`: no `mfa` asked, since someone with a factor always signs in with it. `@aether-os/sign-in`'s `routes.reauthenticate` sends `max_age` (checked again against the ID token's `auth_time`); `acr_values` isn't sent yet, as nothing asks for `mfa`. Atlas's and Iris's `call()` throw `REAUTHENTICATION_REQUIRED` as an `ApiError` instead of signing out; Atlas's delete form shows **Confirm it's you** (`lib/reauthentication.ts`). Erasing an account needed nothing more: Pistis's own page asks for the password and code.
- Others to choose (open question 4): making someone an owner, revoking an owner, Pylon's model keys, Themis's publishing.

## Requiring it

- **Organizations** (Polis): a setting `requireMfa`, `none` (the default), `admins` (owners and admins) or `everyone`, changed by owners only (as `requireVerifiedEmail` is: a `PUT` of the organization's security settings, `If-Match`; Atlas's Settings page). Polis publishes `organization-settings.updated` with `changed: ['security.requireMfa']`, as it does for invitations.
- **Pistis enforces it when issuing**, where it already asks Polis for the person's roles (`extraTokenClaims`, `issuesUserTokens`): a token for an organization whose requirement covers the person's role needs `mfa` in the session's `amr`. At the interaction (Pistis sees the requested `resource` before finishing it) this is the "must add one" or second-factor step above; at a **refresh** it's `invalid_grant`, which the web apps already treat as signing out, so the person signs in again and is asked then. Turning it on therefore takes effect within an access token's lifetime, without new revocation machinery.
- **Platform-wide:** `PISTIS_REQUIRE_MFA` (`false`, `true`) for every password sign-in, for operators who want it everywhere.
- **What people see:** Atlas's Members page shows who has a second factor (`mfaEnabled` on Pistis's `GET …/organizations/{id}/users`, which the page reads already), so owners can see who would be asked before they require it. Kerykes could tell members when their organization starts requiring it (open question 5).
- **Built (step 4):** Polis's `PUT …/settings/security` `{ requireMfa }` (owners only, `If-Match`; `security` on `GET …/settings`; `organization-settings.updated` with `changed: ['security.requireMfa']` and the `security` settings). In Pistis, `MfaRequirements` decides (the organization's setting through `PolisDirectory.mfaRequirement`, Polis's `GET …/settings` with Pistis's own token, for the member's roles; `PISTIS_REQUIRE_MFA` for any sign-in whose `amr` has `pwd`); `mfa` in the sign-in's `amr` meets everything. Where it's checked:
  - **oidc-provider's login prompt** has one more check (`mfa_required`): a session without `mfa` asking for a resource that requires it signs in again (the page says why), so the second factor, or setting one up, always follows a fresh first factor, never an old session.
  - **After the first factor** (`SecondFactorSignIn.nextStep`): a password user with a factor gives it as before; anyone else only when required, giving theirs or, with none, **setting one up** in the same interaction (`MfaSetupController`, `/interaction/:uid/setup/…`: a passkey or security key, or an authenticator app with its QR code; the recovery codes once; then the sign-in finishes with the new factor's `amr`). The pending sign-in remembers the first factor (`pwd` only after a password) and whether it's a setup.
  - **Issuing** (`extraTokenClaims`, refreshes included): `invalid_grant` when the token's `amr` lacks `mfa` and the organization's requirement covers the roles in it (or `PISTIS_REQUIRE_MFA` for a password sign-in), so turning it on reaches every session within an access token's lifetime.
  - **External providers:** since step 5 a provider's own second factor meets it (`fed mfa`, External providers); without one its users give Pistis's own after the provider, setting one up the first time.
  - Not checked: session tokens (they copy a subject token Pistis issued under the requirement, at most an access token's lifetime earlier), API keys and service accounts' tokens (not people).
  - Atlas's Settings page sets it (owners; `lib/security-settings.ts`), its Members page shows "Two-step sign-in" or "No second step". Tests: Polis's `invitations.e2e-spec.ts` (the setting), Pistis's `mfa.e2e-spec.ts` (setting up an app and a passkey while signing in, a refresh refused, a session asked again), `upstream.e2e-spec.ts` (a provider's user) and `mfa-requirements.spec.ts` (the rule, `PISTIS_REQUIRE_MFA`), Atlas's `security-settings.test.ts`.

## Managing factors (Pistis's Security page)

- **`/account/security`** in Pistis, beside `/account/delete`: the person's factors (kind, name, added, last used), adding an authenticator app or a passkey, renaming and removing one, regenerating recovery codes. Iris's and Atlas's account menus link to it.
- **As built (step 1):** the Security page signs in on a form of its own (login and password, then the second factor; counted like the sign-in page's, `SECOND_FACTOR_FAILURES_PER_USER` for codes) to the `pistis.account` cookie below, rather than through an internal OIDC client: one client fewer and no consent round trip, for the same result. Changes need that sign-in to be under 5 minutes old. `/account/delete` keeps its own form and asks for a code there when the account has a factor. Iris's and Atlas's account menus don't link it yet (they have none); the step 2 work on fresh sign-in revisits both.
- **Its own session (design):** the account pages sign in through Pistis's interaction like any app (an internal client, `pistis-account`, with `max_age=300`), then keep a cookie of their own for 15 minutes (`pistis.account`, signed with `PISTIS_COOKIE_KEYS`, `HttpOnly`, `SameSite=Strict`, `Path=/account`, as `/setup`'s is). Changes need that sign-in to be under 5 minutes old with the second factor (fresh sign-in, above). `/account/delete` moves onto the same session.
- **Removing the last factor** turns MFA off for the person; refused while an organization they belong to requires it of them (`MFA_REQUIRED_BY_ORGANIZATION`, naming none). Recovery codes go with it.
- **Every change is emailed** to the person (Pistis's own `EmailSender`, like its other account emails): a factor added or removed, recovery codes made again or used, MFA turned off; with when and from which address, and what to do if it wasn't them.
- **Events:** `user.updated` carries `mfaEnabled` (Polis keeps it on its copy; no new event type). Factors themselves never leave Pistis.

## The operator

- `GET /v1/users/{userId}/factors` (`platform:read`: kinds, names, dates; never a secret or a credential's key) and `POST /v1/users/{userId}/factors/reset` (`platform:manage`): removes every factor and recovery code, so the person's next sign-in sets one up again where it's required. Emailed to the person. How the operator makes sure who's asking is the operator's process, outside Pistis (`identity.md`, Open questions: support access).
- The **root account** (`pistis/CLAUDE.md`, Root account) stays a password from configuration: it only creates the first person's account and is then disabled (open question 6).

## Storage (Pistis)

- **`user_factors`**: `id`, `user_id`, `kind` (`totp`, `webauthn`), `name`, `created_at`, `last_used_at`, and per kind: TOTP's encrypted secret (`secret_ciphertext`, `key_id`) and `last_step`; WebAuthn's `credential_id` (unique), `public_key`, `sign_count`, `transports`, `aaguid`, `backed_up`. Deleted with the user (erasing an account, `deletion.md`).
- **`recovery_codes`**: `user_id`, `code_hash`, `used_at`.
- **`users.mfa_enabled`**: true while the user has a factor (kept in the factors' transaction), for `user.updated` and the operator.
- Pending sign-ins in `oidc_payloads` (kind `MfaChallenge`), with short expiries, pruned as today. **As built:** an authenticator app not yet confirmed is a `user_factors` row with `confirmed_at` null (its secret sealed like a confirmed one's), replaced by the next setup, expiring after 10 minutes and pruned hourly; WebAuthn's challenges (step 3) still go to `oidc_payloads`.

## API and contracts

- `contracts/pistis.openapi.yaml`: the operator's two routes, `mfaEnabled` on users, the new problem codes (`REAUTHENTICATION_REQUIRED`, `MFA_REQUIRED_BY_ORGANIZATION`, `INVALID_SECOND_FACTOR`). The sign-in and Security pages are pages, not API.
- `contracts/pistis.asyncapi.yaml`: `mfaEnabled` on `user.created` / `user.updated`; `amr` on `sign-in.succeeded`, the reason on `sign-in.failed`.
- `contracts/polis.openapi.yaml`: `requireMfa` on organization settings; `mfaEnabled` on members as Atlas reads them.
- Krepis: `auth_time` and `amr` on `Principal`, `@RequireRecentSignIn`, the problem code.

## Build order

1. **Built.** **Authenticator apps and recovery codes** for password users: storage, the second-factor page, the Security page and its session, emails, rate limits, the operator's reset, `mfaEnabled`. Tests: Pistis's e2e suites through the whole sign-in, RFC 6238's vectors.
2. **Built.** **`auth_time` and `amr` on tokens, and fresh sign-in:** Krepis's decorator, the sign-in library's `/auth/reauthenticate`, Polis's organization deletion and Pistis's account erasure using it; Atlas's Settings handling `REAUTHENTICATION_REQUIRED`. Tests: Krepis's `auth.guard.spec.ts`, Pistis's `mfa.e2e-spec.ts` (the claims, a refresh, `max_age`) and `sessions.e2e-spec.ts`, Polis's `organization-deletion.e2e-spec.ts`, Atlas's `reauthentication.test.ts`, and the browser suite confirming before it deletes.
3. **Built.** **Passkeys and security keys** as second factors.
4. **Built.** **Requiring it:** Polis's `requireMfa`, Pistis enforcing it at sign-in and refresh, "must add one", Atlas's Settings and Members, `PISTIS_REQUIRE_MFA`.
5. **Built.** **External providers:** reading upstream `amr`/`acr`, `secondFactor: provider | pistis`.
6. **Built.** Signing in with a passkey alone (`PasskeySignInController`, `amr` `hwk mfa` or `swk mfa`); e2e browser steps (Playwright with Chromium's virtual authenticator for WebAuthn, a TOTP computed in the test).

## Open questions

1. **Passkeys without a password** (step 6): signing in with a passkey alone is built; whether a person may then have no password at all (recovery then is codes or the operator only) is still open: the password stays for now.
2. **Restricting authenticators** (attestation, an AAGUID allowlist) for organizations that must, e.g. hardware keys only.
3. **Pistis factors for people who sign in through a trusted provider:** let them add one anyway, or always leave it to the provider? Step 5 lets them, where a requirement isn't met by the provider (External providers).
4. **Which other actions need a fresh sign-in** (Fresh sign-in, above), and whether organizations choose their own list.
5. **Telling members before a requirement takes effect** (Kerykes), or a grace period in which they're asked to add a factor but not yet refused.
6. **The root account:** a second factor from configuration too (a TOTP secret in OpenBao), or is a short-lived, disabled-after-use password enough?
7. **Remembering a device** ("don't ask again on this browser for 30 days"): convenient, but weakens step 2 to the password on that device. Proposed: no, at least at first.
