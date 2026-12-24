# Invitations

How a person who hasn't signed up yet gets access to an organization: an owner or admin **invites** them with a role, and **Polis grants it** when the person signs up and is linked to their Pistis user. Initium's onboarding is the first caller (`../initium/CLAUDE.md`); Atlas is the other (`../ui/atlas/CLAUDE.md`).

Status: **built** (2026-12-18) in Pistis (`emailVerified`), Polis (invitations, the setting, expiry), Kerykes (the emails, the inviter's notifications) and Initium (the colleagues step); Atlas's pages (the Invitations page, inviting from the People pages) since 2026-12-18. Atlas's `requireVerifiedEmail` setting and Pistis's verification of password users' addresses since 2026-12-23. Open questions are at the end.

## The problem

Polis already records **persons** by email address and links each to the Pistis user with the same address when that user appears (`../polis/CLAUDE.md`, Persons). But a person grants nothing: access is a **membership**, and creating one needs `member:manage`. So a colleague invited during onboarding was `awaiting_sign_up` until an owner or admin notices they've signed up and gives them access in Atlas.

Two other answers were considered and rejected:

- **A platform permission for Initium** (`platform:manage` on memberships, Initium consuming `person.updated`): a service with standing authority to grant any role in any organization, whose decision rests on data it copies. Wider than the need, and it moves a tenancy rule out of Polis.
- **Leaving it to Atlas:** works, but every invited person waits for an admin, and onboarding ends with a to-do list.

## Decision

| Question | Decision |
|---|---|
| **Who grants** | **Polis, as its own rule.** An invitation is a membership granted in advance by someone who may grant it now; Polis applies it when the person is linked to a user. No service gains authority. |
| **Where it lives** | An **invitation** on a person in Polis (`libs/persons`), not a separate service: Polis owns persons, links and memberships, so it can apply the invitation in the same transaction as the link. |
| **Creating one** | `member:manage`, the same as creating the membership directly; **roles `admin`, `member` or `viewer`** (owners are made explicitly, never by invitation). Initium calls it with the owner's own token. |
| **When it's applied** | When the person is **linked** to a user (any of Polis's existing linking paths: the person created for a user who exists, their address changed, a user event bringing a user with the address), **and that user's email address is verified** (below), **and** the invitation is still `pending` and not expired, **and** its inviter still holds `member:manage` in the organization. |
| **Verified email only** | Pistis treats an email address as contact data, never as identity (`identity.md`; `../pistis/CLAUDE.md`, Never by email), and a password sign-up's address is unverified. Granting access on an address match is only safe when the address is **verified**: Pistis adds `emailVerified` to its user events (true when an identity linked to the user reports `email_verified` for that address, or Pistis verifies it itself, below) and Polis keeps it on its copy of users. A link to an unverified address still happens (as today), but the invitation waits. |
| **Behind a flag** | The verification requirement is a **per-organization setting in Polis**, `requireVerifiedEmail`, **on by default** (`engineering.md`: no feature flags in environment variables; behaviour that varies lives in the owning service's data). Only an **owner** can turn it off, it's recorded and published (`organization-settings.updated`), and invitations apply under the setting as it is when they're applied, not when they were made. Turning it off lets people who sign up with a password (unverified until Pistis can verify addresses) get their invited role, at the risk the Security notes describe. |
| **What it grants** | A membership with the invited role. If the user already has a membership in the organization, it's left as it is (an invitation never changes an existing role) and the invitation is `accepted` without one. |
| **Lifetime** | `pending` → `accepted` (applied), `revoked` (by an owner or admin, or because its inviter lost `member:manage` by the time it would apply), `expired` (after `expiresAt`, 30 days by default, at most 90). One `pending` invitation per person. |
| **Consent** | The person joins when they sign up with that verified address: the invitation is what they were sent and what they signed up for. They can leave the organization like any member. (Asking them to accept explicitly first is open question 2.) |
| **Events** | `person-invitation.created`, `.accepted` (with the `membershipId`, null when they were a member already), `.revoked` (`reason`: `revoked`, `inviter_lost_access`, `person_deleted`), `.expired`, on `polis.events`; the membership's own `membership.created` as today, in the same transaction. IDs and the role only: no email addresses. |
| **Tokens** | Nothing new: Pistis reads memberships when it issues a token (`identity.md`), so the person's next token carries the role. |

## In Polis

**Model** (`person_invitations`, in `libs/persons`):

| Field | |
|---|---|
| `id` | UUIDv7 |
| `organizationId`, `personId` | The person invited; one `pending` per person (a partial unique index) |
| `role` | `admin`, `member` or `viewer` |
| `status` | `pending`, `accepted`, `revoked`, `expired` |
| `invitedBy` | The inviter's `sub` (checked again when it's applied) |
| `createdAt`, `expiresAt` | |
| `decidedAt`, `revokedBy`, `revokeReason` | When it stopped being pending, and why |
| `membershipId` | The membership it created, if any |
| `version` | The events' `aggregateVersion` |

**Setting** (on `organizations`, a `settings` `jsonb` with one key to start): `invitations.requireVerifiedEmail`, `true` unless an owner set it to `false`.

**API** (`../contracts/polis.openapi.yaml`):

- `GET /v1/organizations/{organizationId}/settings` (`org:read`) and `PUT /v1/organizations/{organizationId}/settings/invitations` `{ requireVerifiedEmail }` (owners only: Krepis's `org:manage` plus an owner check, as granting `owner` has today; `If-Match` with the organization's `version`). Event `organization-settings.updated` (`organizationId`, `changed`: the keys, and their new values, which hold no personal data).

- `POST /v1/organizations/{organizationId}/persons/{personId}/invitation` `{ role, expiresInDays? }` (`member:manage`): invites them. `409 INVITATION_PENDING` when one is pending; `409 PERSON_HAS_ACCESS` when the person is already linked to a user with a membership (nothing to invite them to). When the person is linked to a user with a verified address but no membership already, it's **applied at once** (and returned `accepted`).
- `GET …/persons/{personId}/invitation` (`member:read`): the current or last one; `GET /v1/organizations/{organizationId}/invitations?status=` (`member:read`) for Atlas.
- `POST …/persons/{personId}/invitation/revoke` (`member:manage`).
- `PersonRequest` gains an optional `invitation: { role, expiresInDays? }`, so a person and their invitation are created in one call and one transaction (what Initium uses).
- `PersonResponse` gains `invitation` (`role`, `status`, `expiresAt`, or null).

**Applying it:** `PersonsService` already has one place a person gets a `userId` (`userFor`, used on create, on an address change and in `onUserChanged`). After a link, it calls `PersonInvitationsService.applyFor(person)` in the same transaction: the checks in the table above (the verified address only while the organization's `requireVerifiedEmail` is on), then `MembershipsService.grantFromInvitation` (a method that skips the caller's permission check because the invitation carries it, and records `createdBy` as the inviter, with the event's `actor` the system). When the user's `emailVerified` turns true later (a `user.updated` event), the same check runs for persons already linked to them; so does turning `requireVerifiedEmail` off, for the organization's linked persons with a pending invitation (in the same transaction as the change, so the owner's decision and the access it grants are one change).

**Expiry:** a small poller (`InvitationExpiry`, every `INVITATION_EXPIRY_INTERVAL_MS`, a minute by default; `FOR UPDATE SKIP LOCKED`, as Seshat's and Hephaestus's) marks pending invitations past `expiresAt` as `expired`, with the event; applying one also checks `expiresAt`, so a late poller never lets an expired invitation through.

**Deleting a person** revokes their pending invitation (`person_deleted`).

**Inviter lost access:** checked at apply time against Polis's own memberships (the inviter has `owner` or `admin`, which grant `member:manage`; for `admin`-role invitations the inviter must still be an owner or admin as now). If not, the invitation is `revoked` with `inviter_lost_access`, and an owner or admin can invite again.

## In Pistis

`emailVerified` on `UserCreated` / `UserUpdated` / `UserDisabled` / `UserEnabled` (`../contracts/pistis.asyncapi.yaml`): true when one of the user's linked identities last reported `email_verified: true` for the user's current `email` (`user_providers.email`, `emailVerified`, which Pistis already keeps). A change in it bumps the user's `version` and publishes `user.updated`. Password users verify their address with a link Pistis emails them itself (`../pistis/CLAUDE.md`, Verifying addresses and resetting passwords; not through Kerykes, so the link never sits in an event): opening it records the address as verified on their password identity, which counts like any identity's. The address is still never used to sign anyone in or to join identities.

## In Initium

The `invitations` step creates each person and then invites them (`POST …/persons/{personId}/invitation`, the person's own token) instead of creating a membership itself. Two calls rather than `PersonRequest.invitation`, because the invitation's own response carries the `membershipId`, and a retry after a lost answer is the same call (`INVITATION_PENDING`: the pending one is read back; `PERSON_HAS_ACCESS`: `member`). Outcomes:

- `member`: applied at once (a verified, signed-up user), or they were a member already;
- `invited`: pending in Polis, applied when they sign up with a verified address (replaces `awaiting_sign_up`);
- the step no longer calls `createMembership`, and needs no adoption of `MEMBERSHIP_EXISTS`.

Each colleague's record keeps the `invitationId` (and the `membershipId` when it applied at once); what happens later is Polis's to say (an onboarding's record says what it asked for, Polis what happened).

## In Atlas and Kerykes

- **Atlas (built):** an **Invitations** page (`/invitations`): the organization's invitations by status (pending, accepted, revoked, expired), newest first, a page at a time, with the person, role, inviter and what came of it (when it expires, or when and why it was decided); a pending one is revoked there (`If-Match` its version). On the **People** pages: an Access column showing who's invited (and whose last invitation expired or was revoked), an optional invite when adding someone (role, 1 to 90 days, 30 by default), and a person's Access panel: Invite someone who hasn't signed up, their pending invitation to revoke, Invite again after one expired or was revoked. The `requireVerifiedEmail` setting is on the **Settings** page (`/settings`; the Invitations page shows it and links there): owners turn it on or off (turning it off asks first), admins see it.
- **Kerykes:** an email to the invited address on `person-invitation.created` ("sign up with this address to join"; `invitation_emails`, one per invitation, sent by the email dispatcher only while Polis still says the invitation is the person's current one, pending and unexpired), and inbox notifications (emailed too) to the inviter on `.accepted` and `.expired` (`invitation_accepted`, `invitation_expired`), only while the inviter holds `member:manage`. Kerykes reads the address and the organization's name from Polis with its own token (events carry none). Without an email service, Kerykes's default `EMAIL_DRIVER=log` writes each email to its log instead (`../kerykes/CLAUDE.md`).

## Security notes

- An invitation can never grant more than its inviter could grant at the moment it's applied, and never `owner`.
- Only a **verified** address matches, unless an owner turned `requireVerifiedEmail` off. A typo in an invitation grants nothing until someone verifies that exact address; expiry bounds how long a mistake stays live, and revoking ends it.
- **With the setting off**, anyone who creates a Pistis user with an invited address before the invitee does gets the role. It's for organizations that accept that (a pilot, a small team inviting people it's about to tell in person), with short expiries; Atlas shows the setting next to pending invitations and says so. Owners only, never `admin`, and never off by default.
- The person ↔ user link is still Polis's existing one (exactly one user with the address, not linked to another person of the organization); an ambiguous address links no one and applies nothing.
- Everything happens in Polis's transaction with the link, published through its outbox: the access and the record of why it was granted can't diverge.

## Open questions

1. ~~**Verifying password users' addresses.**~~ Built (2026-12-23): Pistis emails a single-use link itself (Kerykes would have had the link in an event), for now to its log only.
5. **A platform default.** Should platform operators be able to force the setting on for every organization (for a hosted offering), above the owners' choice?
2. **Explicit acceptance.** Apply on sign-up (proposed), or show the person their pending invitations after sign-in (Iris) and apply when they accept? The second is friendlier for people in several organizations, and needs a "my invitations" read keyed on the verified address.
3. **Project roles.** Invite into projects too (`projectRoles` on the invitation, applied as project memberships), so onboarding's colleagues land in the first project?
4. **Domains.** Let an organization claim a verified email domain and admit anyone from it as `member` (a standing invitation)? Useful for companies, and needs domain verification.
