# Push notifications and the Android companion app

How a person's phone learns that something needs them: an Android app that signs in to Aether-os and receives push notifications through Firebase Cloud Messaging (FCM), and the push channel in **Kerykes** that sends them. iOS comes later (open question 1).

Status: **Proposal** (2026-12-30). Step 1 built without the app itself (2026-12-30): Pistis's `aether-android` client, Faber's `kind: mobile-app` (`apps/android/faber.yaml`) and Iris's `assetlinks.json`. Step 2 built (2026-12-30): Kerykes's push subscriptions, their sweep and the single-notification route. Step 3 built (2026-12-30): sending through FCM, `push_deliveries` and push in the preferences. The rest is design. Read with `notifications.md` (Kerykes's notifications, preferences and delivery), `identity.md` (tokens), `api.md`, `events.md` and `deletion.md`.

## Decisions

| Decision | Choice |
|---|---|
| The app | An Android companion app: sign in, receive notifications, act on what waits for the person. Not a second Iris. |
| Signing in | Pistis, as a public OIDC client like `iris` and `atlas`: authorization code with PKCE, a refresh token kept in Keystore-backed storage. |
| Who owns push | **Kerykes.** Push is a delivery channel beside in-app and email. Pistis gets no device or FCM entity. |
| Subscriptions | Per user and installation, in Kerykes (`push_subscriptions`). One installation belongs to one user at a time. |
| Payload | **IDs only.** No titles, names or content go through Google; the app fetches the notification with its own token. |
| Sending | A `PushSender` interface beside `EmailSender`: FCM's HTTP v1 API, or a log sender (the default). |
| FCM's credentials | The FCM service account's key in OpenBao, loaded with Krepis's `loadOwnSecrets`. Never in the database or env files. |

## Signing in (Pistis)

The app signs in like Iris does, as a native app (RFC 8252).

- **A public client** in Pistis (`aether-android`, `application_type: native`, `token_endpoint_auth_method: none`), with the `authorization_code` and `refresh_token` grants. PKCE (`S256`) is required, as for every Pistis client.
- **AppAuth for Android** runs the flow in a Custom Tab, so the person signs in on Pistis's own page, with their password, passkey, second factor or external provider. The app never sees a password.
- **The redirect** is an Android App Link (preferred): `https://<Iris's host>/app/oauth/callback`, verified by an `assetlinks.json` that Iris serves at `/.well-known/assetlinks.json` (the package name and signing certificates' fingerprints, from Iris's configuration). A custom scheme (`dev.aetheros.app:/oauth/callback`) is the fallback, for local development and builds without verified links.
- **`offline_access`** (with `prompt=consent`, as Pistis requires) gives a refresh token. Pistis rotates it on every use. Access tokens stay short (`ACCESS_TOKEN_TTL_SECONDS`).
- **Storage:** the refresh token is encrypted with a key in the Android Keystore (hardware-backed where the phone has it). Access tokens are kept in memory only.
- **One organization per token** (`identity.md`): the app asks for the organization the person picks (`resource=urn:aether-os:org:<id>`), as Iris does. A push can be about another organization the person belongs to, so the app must get a token for it without a sign-in page. Proposal: Pistis's refresh grant takes `resource` for any organization the person is still a member of, checked against Polis as every issue is (open question 7).
- **Pistis gets no device table.** Push is Kerykes's channel, not identity. If signed-in devices with sign-out per device are wanted later, they are Pistis's grants and refresh tokens (one grant per installation), not a new entity (open question 4).
- **Registering the client** (built): in Pistis's built-in development clients (beside `iris` and `atlas`), with the custom scheme only, since an App Link needs an https host the phone verifies, which `localhost` isn't. In a deployment, through Faber's `PISTIS_CLIENTS`: the app deploys nothing and isn't a workspace package, so its descriptor is small and lives at `apps/android/faber.yaml` (`kind: mobile-app`: its `pistisClient`, `appLinks: iris`, an optional `redirectScheme`; `../faber/CLAUDE.md`, Mobile apps), and `faber generate` writes the client into Pistis's program with the others (`application_type: native`, the redirect `https://<Iris's host>/app/oauth/callback`; the custom scheme only when the descriptor names one).
- **Iris's App Links** (built, `../ui/iris/CLAUDE.md`): `/.well-known/assetlinks.json` from `ANDROID_APP_PACKAGE` and `ANDROID_APP_CERT_FINGERPRINTS` (a `404` while unset), and a plain page at `/app/oauth/callback` for a browser that gets there without the app (the code is neither shown nor used).
- **Signing out:** the app deletes its push subscription first (below), then revokes its refresh token at Pistis's revocation endpoint, then drops its tokens. Pistis's session in the browser stays until the person signs out there too.

## Push subscriptions (Kerykes, built)

Kerykes keeps where each person's notifications can be pushed.

`push_subscriptions`:

| Column | |
|---|---|
| `id` | UUIDv7 |
| `user_id` | The token's `sub` |
| `installation_id` | A UUID the app generates once per installation, unique |
| `platform` | `android` (`ios` later), text with a check constraint |
| `token` | The FCM registration token |
| `app_version` | The app's version name |
| `created_at`, `last_seen_at` | `timestamptz` |

The API (`contracts/kerykes.openapi.yaml`), following `api.md` (UUIDs, no `PATCH`, problem details). Every route takes the person's own token only (`subType: user`; anything else is `403`), with an organization or none (these routes have no organization in their path), and touches only the caller's own subscriptions:

- `PUT /v1/push-subscriptions/{installationId}`: create or replace (`platform`, `token`, `appVersion`). It always sets `lastSeenAt`. `200` with the subscription, `201` when new.
- `DELETE /v1/push-subscriptions/{installationId}`: `204`, again too. Another user's installation is a `404`.
- `GET /v1/push-subscriptions`: the caller's own, newest first, cursor-paged.

Rules:

- **One installation, one user.** A `PUT` for an installation registered to another user moves it to the caller (the phone was signed in to another account): the row is replaced, never shared. The same FCM token under another installation is removed too (the unique index is on `installation_id`, and the `PUT` deletes other rows with the token), so a phone never gets two copies of a push.
- **When the app registers:** after every sign-in, in FCM's `onNewToken`, and when the app starts (at most once a day, so `lastSeenAt` stays fresh without a request per start).
- **No events.** Subscriptions are per user, not an organization's, so they aren't on `kerykes.events` and Mnemon doesn't record them.
- **A new single-notification route** for the app: `GET /v1/organizations/{organizationId}/notifications/{notificationId}` (`org:read`, the caller's own; another's is a `404`). The inbox lists notifications today but doesn't read one.

## Last seen and cleanup

- **`lastSeenAt`** is when Kerykes last heard from the installation. It's for cleanup, never for deciding whether to send.
- **FCM says the token is dead:** `UNREGISTERED`, or `INVALID_ARGUMENT` naming the token, deletes the subscription. An `INVALID_ARGUMENT` about anything else is our bug: logged, and the subscription is kept.
- **A sweep** deletes subscriptions not seen for 90 days (`PUSH_SUBSCRIPTION_MAX_IDLE_DAYS`), a poller like Kerykes's email dispatcher (in batches, `FOR UPDATE SKIP LOCKED`).
- **Erased accounts** (`deletion.md`): Pistis's `user.deleted` deletes the user's subscriptions and their push deliveries, with their notifications and preferences (`AccountErasure`).
- **Organizations' purges don't touch them:** subscriptions are per user. A deleted organization's notifications go with its purge, and its pushes stop because there's nothing left to send.

## Push as a channel

Push sits beside in-app and email in each user's preferences (`notifications.md`, Preferences).

- **Per type:** `default`, `immediate` or `off`. There's no digest: a push the next morning is worth less than the inbox.
- **Defaults** (`default` follows these):

| Pushed at once | Not pushed |
|---|---|
| Drafts waiting for review (`review_requested`) | A task finished (`task_succeeded`) |
| A workflow waiting for an approval (`workflow_approval_requested`) | Work paused, budgets nearly used (`task_paused`, `budget_threshold`) |
| A council's plan waiting for review (`plan_review_requested`) | Memberships and invitations (`membership_granted`, `invitation_accepted`, `invitation_expired`) |
| A task the person asked for failed (`task_failed`) | Agents and skills (`agent_regression`, `skill_candidate_ready`, `skill_signal_declined`) |
| Work assigned to the person as responsible or reviewer (`work_assigned`) | Knowledge (`knowledge_review_due`, `knowledge_expired`, `knowledge_indexing_failed`) |
| Work waiting for the person's review (`work_review_requested`) | The rest (`plan_application_stopped`, `catalog_share_offered`, `person_account_deleted`, `organization_deletion_requested`, `meeting_bot_failed`) |

  The pushed ones need the person soon. The others can wait for the inbox or email.
- **Preferences stay per organization,** as Kerykes keeps them today (`notification_preferences`, a `push` map beside `email`). **Subscriptions are per user:** a phone gets pushes from every organization its person belongs to. Turning push off for one organization means setting its types to `off` there. Open question 2 asks whether a single switch per organization is wanted.
- **Checked again before sending,** like email: `mayReceive` (the recipient still holds the permission, is an active user). A notification never reaches a phone its person may no longer see.

## The payload

Only IDs pass through Google:

```jsonc
{
  "message": {
    "token": "<FCM registration token>",
    "data": {
      "v": "1",
      "notificationId": "<uuid>",
      "type": "review_requested",
      "organizationId": "<uuid>",
      "link": "/orgs/<org>/projects/<project>/tasks/<task>"
    },
    "android": { "priority": "high", "ttl": "3600s", "collapse_key": "<notificationId>" }
  }
}
```

- **No titles, names or content:** not the project's name, not the organization's. Google sees that a person got a notification of a type, and nothing about the organization's work.
- **Data messages only.** The app builds the visible notification: it gets a token for the organization (refreshing if needed), reads the notification from Kerykes (`GET …/notifications/{id}`) and shows its title and text. If it can't (no network, signed out, the notification gone, the token refused), it shows a generic one ("Something in Aether-os needs you"), which opens the inbox.
- **Priority:** `high` for what's pushed at once by default (a person is waiting), `normal` for the rest. Android expects a high-priority message to show a notification, and the app always shows one.
- **TTL:** an hour. A push the phone gets later than that is dropped, and the inbox has it.
- **Collapse key:** the notification's ID, so a retried send replaces itself instead of showing twice. FCM keeps at most four collapse keys per offline device, so a phone that comes back after a long time gets only the latest; the app also drops a notification ID it has shown.
- **Channels on Android:** one notification channel per group (reviews and approvals, work, failures), so people can silence a group in Android's own settings.

## Sending (Kerykes, built)

- **`PushSender`** (`kerykes/libs/notifications`), an abstract class like `EmailSender`, chosen by `PUSH_DRIVER`:
  - `log` (the default): writes each push to Kerykes's log (the IDs; the token shortened), for local development. A warning at start in production.
  - `fcm`: FCM's HTTP v1 API (`POST https://fcm.googleapis.com/v1/projects/<project>/messages:send`), with an OAuth access token Kerykes gets for the service account (`https://www.googleapis.com/auth/firebase.messaging`), cached until it expires.
  - `none`: deliveries are recorded `skipped`.
- **Configuration:** `FCM_PROJECT_ID`, and the service account's JSON key as `FCM_SERVICE_ACCOUNT`, loaded from OpenBao by Krepis's `loadOwnSecrets` (`OPENBAO_SECRETS=FCM_SERVICE_ACCOUNT=platform/services/kerykes/fcm-service-account`). Never in the database, `.env` files or Faber's descriptors: Faber passes the path only (`faber.yaml`'s `secrets`). `PUSH_POLL_INTERVAL_MS`, `PUSH_MAX_ATTEMPTS`, `PUSH_RETRY_BACKOFF_MS`, like email's.
- **In the background:** `notify` records a `push_deliveries` row in the notification's transaction for each recipient with a phone subscribed whose choice for the type is to push (`pending`, or `skipped` with `PUSH_DRIVER=none`); nothing for the rest, as an email turned off records nothing. A `PushDispatcher` claims due ones like `EmailDispatcher` (`FOR UPDATE SKIP LOCKED`, a lease), checks `mayReceive`, and sends to each of the user's subscriptions at that moment.
- **Retries:** `429`, `5xx` and no answer are retried with backoff, doubled each time (FCM's `Retry-After` when it sends one), up to `PUSH_MAX_ATTEMPTS`, only for the subscriptions that failed. A dead token deletes its subscription (above) and isn't a failure. A delivery older than the TTL is dropped (`expired`).
- **Network:** a deployment lets Kerykes reach `fcm.googleapis.com` and `oauth2.googleapis.com` (Faber's targets don't limit services' egress yet, so there's nothing to list; a firewall in front of a deployment must allow both). `/health` checks that the service account can get a token (`fcm`, not required: pushes wait).

## Opening a notification

- **The app's own screens first:** the notification's `link` is an Iris path. The app maps the paths it has screens for (below) to them.
- **Iris otherwise:** a path the app has no screen for opens Iris's page in the browser (a Custom Tab). The person may need to sign in there; the app's tokens aren't shared with the browser.
- **App Links on Iris's paths:** the app also claims those Iris paths it has screens for (through the same `assetlinks.json`), so an Iris link opened anywhere on the phone, in an email for example, opens the app. It never claims paths it can't show.
- **Marking read:** opening a notification marks it read through Kerykes's existing `POST …/notifications/{id}/read`. Dismissing it on the phone doesn't.

## What the app does first

A short first version:

- Sign in, and choose among the person's organizations (Polis's `GET /v1/memberships?subject=`).
- The inbox (Kerykes: the list, the unread count, read and unread, mark all read).
- A notification's page, linking to what it's about.
- Approving, rejecting or requesting changes on a task's drafts (Hephaestus's review routes, `task:approve`), and deciding a workflow's approval (Kairos's approval routes).
- A task's status: its state, executions and artifacts' titles (Hephaestus), read only.
- Push preferences (Kerykes's preferences for the organization).

It calls only the services' public APIs, with the person's own token: Kerykes, Hephaestus, Kairos, Polis. No backend of its own. Every permission is the service's to check, as for Iris.

## Security

- **Tokens are never logged:** Krepis's logger redacts `Authorization` and token fields, and the app logs none. The app's crash reporting (if any) leaves them out.
- **The FCM token is a secret-ish identifier:** whoever has it can push to the phone only with our Firebase project's credentials, but it identifies an installation. It's never returned to anyone but its own user, never put on events, and shortened in logs.
- **Rate limits** (`api.md`): `PUT` and `DELETE /v1/push-subscriptions/{installationId}` at 30 an hour per caller (`push-subscriptions.write`), more than a phone needs. The single-notification route falls under the default.
- **Play Integrity** (whether the app checks it's the genuine app on a genuine device before registering) is open question 3.
- **A lost phone:** today the person can change their password, but that doesn't end refresh tokens already issued (`../pistis/CLAUDE.md`, open). Ending the lost phone's grant from another device needs Pistis's per-device sessions (open question 4). Until then an operator can disable the account. Removing the phone's push subscription is in the person's hands meanwhile: the app's push settings list their installations (`GET /v1/push-subscriptions`) with **Remove**.

## Open questions

1. **iOS:** APNs through FCM (one sender, FCM's tokens on both) or directly (one fewer party between us and Apple, a second sender).
2. **Muting an organization:** a single switch per organization, or is setting its types to `off` enough?
3. **Play Integrity:** check the app and device before accepting a subscription, or rely on the person's token alone?
4. **Per-device sign-out in Pistis:** one grant per installation, listed on Pistis's Security page, each revocable, ending its refresh tokens.
5. **Where the app lives:** in this monorepo (`apps/android/` or a component of its own, its build and tests in CI, a Gradle step beside pnpm) or its own repository (its own release cadence, the contracts consumed as a published package).
6. **Quiet hours:** hold pushes at night in the person's time zone (Kerykes knows it for the digest), or leave that to Android's Do Not Disturb?
7. **Tokens for other organizations:** Pistis's refresh grant taking `resource` for another organization the person is a member of (above), or a sign-in in a Custom Tab each time the app switches.

## Build order

1. **Signing in:** ~~Pistis's `aether-android` client (built in for development; `kind: mobile-app` in Faber writing it into `PISTIS_CLIENTS`), Iris's `assetlinks.json`~~ (built, 2026-12-30), the app's sign-in with AppAuth, organization choice and Keystore storage (with the app).
2. ~~**Subscriptions in Kerykes:** the table and its migration, the three routes with their rate limit, the sweep, `user.deleted`, the single-notification route.~~ Built (2026-12-30; `../kerykes/CLAUDE.md`, Push subscriptions).
3. ~~**Sending:** `PushSender` with FCM and the log sender, `push_deliveries` and `PushDispatcher`, the FCM key through `loadOwnSecrets`, push in the preferences (contract, Kerykes, Iris's preferences page), Faber's secret path and egress hosts.~~ Built (2026-12-30; `../kerykes/CLAUDE.md`, Push; Faber's targets limit no egress, so there were no hosts to add).
4. **The app's inbox:** fetching and showing a pushed notification, the inbox, deep links and App Links on Iris's paths, marking read.
5. **Approving from the app:** a task's drafts and a workflow's approvals, and a task's status.
