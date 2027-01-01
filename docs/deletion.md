# Deleting people, organizations and projects

**Status:** design (2026-12-27); steps 1 to 4 built (deleting an organization through Polis's API and every service's purge, its work stopped and its owners emailed when it's asked; deleting an archived project, from Atlas too; erasing a person's account; Atlas's Delete this organization, keeping it, and its progress; Built so far below). It answers two items of `missing.md`: **deleting a user and their personal data** (section 2) and **organization and project deletion** (`events.md`: `organization.deleted` and `project.deleted` are listed, never published).

Today Pistis can disable a user but not delete one, Polis can suspend an organization and archive a project but delete neither, and only a Polis **person** can be deleted (`DELETE …/persons/{id}`: teams, agent placements and pending invitations follow, Ergon and Episteme keep an ID-only tombstone of the person and end their assignments). A platform that holds people's names, addresses and work has to be able to forget them, and an organization that leaves has to be able to take its data with it.

These are two different things, with different owners, and the design keeps them apart:

| | Erasing a person's account | Deleting an organization or project |
|---|---|---|
| Whose data | The person's own: their account, sign-ins, their copy in Polis, what was sent to them | The organization's: everything every service keeps under its `organizationId` (or `projectId`) |
| Who asks | The person (or the platform's operator on their behalf) | The organization's owner (a project: its admins) |
| What remains | The organization's own records about the work they did, attributed to "a deleted user" | Nothing but a tombstone: its ID, when it was deleted, by whom |
| Owner | Pistis, with Polis and Kerykes | Polis, with every service |

## What's where (the map)

Names and email addresses are in few places, because services share people by ID (`sub`, `personId`) and look addresses up when they need them:

| Service | Personal data | Otherwise |
|---|---|---|
| **Pistis** | `users` (name, email, last sign-in), `user_providers` (external subject and email), password credentials, email tokens, OIDC sessions and grants | Service accounts and API keys (the organization's) |
| **Polis** | `users` (its copy of Pistis's), `persons` (name, email, description, gender), invitations (by person) | Memberships (`subject` = the `sub`) |
| **Kerykes** | Notifications (`recipient`; titles and bodies in Aether-os's words, which may name a project), email deliveries, preferences, its membership copy (subs) | Addresses are looked up at send time, never stored |
| **Ergon**, **Episteme** | An ID-only copy of persons (status `active` / `deleted`) | Comments, reasons, knowledge content: written by people, the organization's |
| **Seshat**, **Hephaestus**, **Agora**, **Kairos**, **Themis**, **Kriterion**, **Archeion**, **Initium**, **Loculus**, **Pylon**, **Proxenos** | Only subs (`createdBy`, actors) | The organization's content |
| **Mnemon** | Actor subs; payloads (IDs and states; Pistis's user events never reach it, `audit.md`) | The organization's record |

So **erasing an account** means Pistis, Polis's copy and Kerykes: everywhere else a `sub` remains, which after erasure points at nothing that says who it was. And **deleting an organization** means every service, since every service keeps tenant data.

## Erasing a person's account

### Asking

- **The person:** on Pistis's own account pages (`/account/delete`, beside `/account/forgot-password` and `/account/verify-email`), **Delete my account**: they type their email address to confirm and sign in again first (a fresh authentication, `max_age=0`), so a session left open elsewhere can't do it.
- **The operator:** `DELETE /v1/users/{userId}` with a platform token holding `platform:manage` (as for disabling a user, `../pistis/CLAUDE.md`), for a request that comes by mail.
- **Refused while they're an organization's only owner** (`409 SOLE_OWNER`, naming the organizations, asked of Polis): an organization without an owner can't be managed. They hand it over (Atlas's Members) or delete it first.

### Erasing

Pistis does it at once, in one transaction:

1. Deletes the password credential, linked identities (`user_providers`), email tokens, OIDC sessions and grants, and revokes every refresh token: the person is signed out everywhere.
2. Keeps a **tombstone** in `users`: the ID, `status: deleted`, `deletedAt`; `displayName` and `email` cleared. The `sub` must never be issued again, and services that show who did something need to tell "deleted" from "unknown".
3. Publishes `user.deleted` (`userId` only, like `person.deleted`: no name or address).

Then the others, from the event (idempotent, as every consumer is):

- **Polis** deletes its copy of the user, deletes the person's **organization and project memberships** (each publishing `membership.revoked`, so every service refuses tokens issued before, as for any revocation), and **unlinks** their persons (`persons.userId` set to null, `person.updated`).
- **Kerykes** deletes their notifications, email deliveries and preferences.
- **Every UI** shows a sub that resolves to a deleted user as "Deleted user" (Pistis's user lookup returns the tombstone's status).

### What it doesn't delete, and why

- **The persons.** A person is the organization's record of someone who works there (its name, role, departments, teams), created by the organization, and may exist before and without an account. It isn't Pistis's to delete. The organization's owners and admins are told (Kerykes, `person_account_deleted`, linking to the person in Atlas) and decide: **Delete** (the existing person deletion), or keep the record without the link.
- **What they did:** comments, knowledge, work, versions and reviews they wrote are the organization's content, made in its name; their `createdBy` keeps the sub, now shown as "Deleted user". Text they wrote that names themselves stays: the organization can edit or delete it like any content (Ergon's comment deletion leaves a tombstone).
- **The audit log** keeps the sub on its entries until their retention ends (400 days): the record of who did what is the organization's, and keeping it is its legitimate interest; the sub no longer identifies anyone outside the organization's own memory.
- **Backups** hold the erased data until they expire (`backups.md`): erasure is complete once the last backup taken before it is gone, 35 days by default (`aether:backup.retentionDays`). A restore to a moment before an erasure brings the account back, so the restore lists the erasures made since and applies them again (`backups.md`, Restoring): from the **erasure ledger**, where Pistis and Polis write each erasure as they make it (the backup bucket's `erasures/`, IDs only, Krepis's `ErasureLedgerModule`), or without one from the damaged databases.

## Deleting an organization

### Asking, and a grace period

- The organization's **owner** asks in Atlas (Settings, **Delete this organization**: they type its slug, and sign in again first). Polis: `POST /v1/organizations/{id}/delete` (`org:delete`, owners only), and `POST …/cancel-deletion` while it can still be cancelled.
- The organization moves to **`deleting`**, with `deleteAfter` **30 days** later (`ORGANIZATION_DELETION_GRACE_DAYS`): like `suspended`, it refuses writes in every service (they already refuse writes to a suspended organization), its tasks are cancelled and its automations stop (`organization.deletion-requested`, handled as a suspension), and every owner is emailed (Kerykes) with how to cancel. Mistakes and a compromised owner account are the reason for the wait.
- After the grace period, Polis publishes **`organization.deleted`** (`organizationId` only) and the organization becomes `deleted`. From then on nothing can bring it back.

### Purging

*As built, the purge differs from the first plan in this section: see Built so far.*

Every service deletes what it keeps for that organization, in batches, from the event: rows by `organizationId` (with what hangs off them), secrets under `orgs/{organizationId}/` in OpenBao (Pylon's keys, Hephaestus's tool credentials, Proxenos's), Loculus's stored objects, Seshat's passages and embeddings, Mnemon's entries, Kerykes's notifications, Proxenos's installations and links (the GitHub App uninstalled from the organization's GitHub accounts first).

- **Krepis** gives every service the same machinery: a `TenantPurgeModule` with a handler per service (`purgeOrganization(id)`, `purgeProject(id)`) that deletes in batches of a thousand inside short transactions, resumable, run by the inbox from the event so a crash continues where it stopped; and when it's done, the service publishes **`tenant-purge.completed`** (`organizationId`, `projectId` or null, `service`).
- **Polis** waits for every service in its list (`PURGING_SERVICES`) to report, shows the progress to the platform's operator, and only then deletes its own rows (projects, departments, persons, teams, memberships, invitations), keeping a tombstone: the ID, its slug (so it isn't reused for 90 days, to keep old links from reaching someone else), `deletedAt`, `deletedBy`.
- **What stays elsewhere:** subs of the organization's members in other organizations' data (they're people, not the organization); Pylon's metering totals for the platform's own billing, aggregated without content (`pylon.md`); the platform-level log lines in Loki until their retention.

### Projects

The same, smaller: a project must be **archived** first, then its admins (`project:manage` and the organization's owners and admins) delete it from Atlas's project page; no grace period, since archiving is the pause. Polis publishes **`project.deleted`**; services purge by `projectId` (Hephaestus's tasks, executions and artifacts, Loculus's files, Seshat's knowledge, Kairos's automations and workflows, Ergon's work in it, Episteme's project-owned resources, Themis's project policy sets, Proxenos's links, Archeion's renders, Mnemon's entries for it) and report `tenant-purge.completed` with the project. Branches and pull requests on GitHub stay: they're the repository's.

## Built so far (steps 1 to 4)

- **Krepis** (`krepis/src/purge`): `TenantPurgeModule.forRoot(options)`, imported by every service but Polis. It handles Polis's `organization.deleted` and `project.deleted` (each service subscribes to them, `TENANT_PURGE_SUBSCRIPTIONS`) in the inbox's transaction: first the local event `krepis.tenant-purge` (`TENANT_PURGE`) for what isn't rows, then `TenantPurger` deletes every row of the tenant, then it publishes `tenant-purge.completed` (`organizationId`, `projectId`, `service`, `deletedRows`). One transaction per service, not batches: a failure rolls everything back and the message is delivered again, and a purge run twice deletes nothing more. **Which rows** isn't listed per service: every table with an `organization_id` column (`project_id` for a project; more with `organizationColumns`, `projectColumns`, and `tableColumns` for a table keyed by the tenant itself, such as Hephaestus's copy of Polis's organizations), plus every table that reaches one through a foreign key that doesn't cascade (from Postgres's catalog) or a reference declared in `references` (rows hanging off others by ID without a foreign key, such as Hephaestus's execution events), deleted children first. Never `inbox`, `outbox`, `migrations` or `access_changes` (a deleted organization's tokens stay refused until those age out), nor what `exclude` names. A new table with an `organization_id` is purged without anyone remembering to.
- **What isn't rows:** Pylon deletes its model keys from OpenBao (`ModelKeyPurge`), Hephaestus its tool servers' credentials (`ToolServerPurge`), Loculus its stored objects (`FilePurge`); each reads the rows before they go. Proxenos uninstalls the GitHub App from each of the organization's installations GitHub still has (`InstallationPurge`: `DELETE /app/installations/{id}` as the app; its secret is the platform's, so nothing of the organization's is in OpenBao): the app keeps no access to the organization's repositories, and GitHub not answering fails the purge, which is delivered again. Hephaestus's routine tokens are a person's, under their user: see accounts below.
- **Polis:** `POST …/delete` with `{ confirmSlug }` (the organization's slug typed again: `CONFIRMATION_MISMATCH`; `If-Match`), owners only and people only (`org:delete` is people-only), signed in within 5 minutes (`@RequireRecentSignIn(300)`, `401 REAUTHENTICATION_REQUIRED` otherwise; `mfa.md`, Fresh sign-in). `deleting` with `deleteAfter` (`ORGANIZATION_DELETION_GRACE_DAYS`, 30), refusing writes as a suspended organization does (every service maps `deleting` and `deleted` to suspended, Hephaestus's copy from `organization.deletion-requested` and `.deletion-cancelled`), `POST …/cancel-deletion`, `GET …/deletion` (the services and what each reported). A poller (`ORGANIZATION_DELETION_INTERVAL_MS`) marks organizations past their grace period `deleted` and publishes `organization.deleted`; once every service of `ORGANIZATION_PURGING_SERVICES` has reported (`organization_purges`), Polis purges its own rows with the same `TenantPurger` and keeps the organization's row as its tombstone (name replaced by the slug, settings emptied, `purgedAt`); 90 days after the deletion the slug is freed (`deleted-<id>`).
- **Mnemon** purges the organization's entries like any service and records neither `organization.deleted` nor anyone's `tenant-purge.completed` after it, so its log of the organization doesn't start again.
- **Pylon's metering** goes with the rest: there's no billing to keep totals for yet.
- **Its work stops when deletion is asked** (`organization.deletion-requested`): **Hephaestus** cancels every unfinished task of the organization, subtasks included (`OrganizationDeletionTasks`, `TasksService.cancel` as people cancel, so their drafts become `partial` and their sandboxes go); **Kairos** cancels its running workflow runs (`task.cancel` for a task a step is waiting on) and keeps a copy of the organization's state (`organization_states`, from `organization.suspended`, `.reactivated`, `.deletion-requested`, `.deletion-cancelled`), so none of its automations fires while it's suspended or being deleted: no runs, no commands; a schedule's times wait and fire once when it's active again. **Kerykes** emails the owners (`organization_deletion_requested`, owners only through `org:delete`: when it goes and that any of them can keep it in Settings). Keeping the organization brings nothing cancelled back.
- **Projects (step 2):** Polis's `DELETE …/organizations/{id}/projects/{projectId}` (`project:manage`, people only: a service account or session is 403; archived ones only, `PROJECT_NOT_ARCHIVED`; `If-Match`; `204`, then `404`) deletes the project's project memberships with `TenantPurger`, then its row, and publishes `project.deleted` (`organizationId`, `projectId`) in the same transaction. No grace period (archiving is the pause) and no tombstone: the slug is free again, and Mnemon's `project.deleted` entry is the record (it purges the project's other entries first). Every service purges by `project_id` through the same `TenantPurgeModule`; where a project's rows hang off others by ID without a `project_id` or a foreign key, the service declares them in `references` (Ergon's work items' activity, assignments, comments and their revisions, dependencies both ways, executions, handoffs and artifact links; Episteme's versions, reviews, attachments, record and relationships both ways; Kairos's workflow step runs; Kriterion's evaluation results; Themis's policy set versions; Hephaestus's execution knowledge, routine runs and task template versions), found by listing, on every migrated schema, the tables a project's purge wouldn't reach. Two hooks: Ergon deletes the artifacts linked only to the project's work (`WorkPurge`; one also linked to other work stays), and Episteme queues the project's attachment files for its sweeper to delete in Loculus (`KnowledgePurge`: they're the organization's files there, which Loculus's own project purge doesn't reach). Atlas: **Delete this project** on an archived project's page, its slug typed again. Kept on purpose: Initium's plan applications (the organization's record of what it set up), Proxenos's pull requests (the repository's), Kairos's task cancellations (a few days' bookkeeping), the organization's copies (agents, persons) and Pylon's agent keys. Tests: Polis's `test/project-deletion.e2e-spec.ts`, Ergon's `test/project-purge.e2e-spec.ts`, Episteme's governance e2e (the queued files), and the purge's SQL with the references on every migrated schema.
- **Accounts (step 3):** as designed above, with these differences.
  - **Pistis:** `users.status` gains `deleted` and `deleted_at` (migration `UserDeletion`). `AccountErasureService.erase` asks Polis for the organizations the person alone owns (`PolisDirectory.soleOwnerships`: their owner memberships, then each organization's memberships for another owner) and refuses with `409 SOLE_OWNER` naming them; otherwise one transaction deletes their identities (and with them the password credential), email tokens and every `oidc_payloads` row of theirs (sessions, grants, codes, refresh tokens, interactions), clears the user to the tombstone (`displayName` empty, no email, version + 1) and publishes `user.deleted`. Again is `204` and changes nothing; a tombstone can't be changed, disabled or enabled (`404`), and `POST /v1/users/announce` re-sends `user.deleted` for it. The login is free for a new account. **The account page** (`/account/delete`) asks for the login and password, and the email address typed again, instead of a fresh sign-in through OIDC (`max_age=0`): Pistis's own pages have no session to check, and a password asked there is the same proof. Rate-limited like sign-in (its failures count against the login). Someone who signs in only through an external provider has no password: the page tells them to ask the operator, who uses `DELETE /v1/users/{id}`.
  - **Polis** keeps a tombstone in its copy of users (`status: deleted`, name and address cleared, migration `UserTombstones`) rather than deleting the row, so a late `user.updated` can't bring them back (newest version wins). It removes their memberships without the `LAST_OWNER` check, since Pistis refused the sole owner first; an owner added and the other removed between Pistis's check and the event could leave an organization without an owner (rare: an operator can grant one). For each linked person it publishes `person.updated` (unlinked) and `person-account.deleted` (`personId`, `userId`), which Kerykes turns into `person_account_deleted` for the owners and admins (`member:manage`), linking to `/orgs/<org>/people/<person>` (Iris redirects it to Atlas).
  - **Kerykes** deletes the user's notifications with their email deliveries and their preferences in every organization (`AccountErasure`).
  - **UIs:** Atlas names a member whose user is a tombstone "Deleted user" (they rarely appear: their memberships go at once); elsewhere a sub nobody resolves keeps showing as its ID's start, as for anyone unknown. Mnemon doesn't record `user.deleted` (it binds only Pistis's organization events).
  - **Hephaestus** deletes the person's routine tokens in OpenBao (`RoutineCredentials.onUserDeleted`: every secret under `users/<sub>/claude-routines/`, listed with Krepis's `SecretStore.list`); OpenBao not answering fails the event, which is delivered again. A deleted person's routine agent runs no more (only its owner's work uses it, and its token is gone). Agora's routine versions keep the deleted user's sub as `ownerUserId`, as `createdBy` keeps it.
- **Tests:** Krepis's purge (unit: the order; Postgres: tables, foreign keys, the hook, the event, a second delivery), Polis's deletion lifecycle and its API, Mnemon's and Loculus's purge from the event, Hephaestus's tenancy; the purge's SQL was run against every service's migrated schema.
- **Atlas (step 4):** Settings (`ui/atlas/app/orgs/[organizationId]/settings`) ends with **Delete this organization** for an active organization's owners (admins read that only owners do): the slug typed again before the button works, checked again in the Server Function and by Polis, with the organization's version as `If-Match`. When Polis asks for a fresh sign-in, the form shows **Confirm it's you**, through Pistis again (`/auth/reauthenticate`), back to Settings to delete it once more. While it's `deleting`, Settings shows when it was asked, how many days are left and the day it goes (`GET …/deletion`), and **Keep the organization** for owners (`cancel-deletion`); the sidebar shows *Being deleted* under its name. The services' purges are listed once any has reported. **Pistis** now issues tokens for a `deleting` organization to its owners only (`issuesUserTokens`: everyone else is refused as for a suspended one), or no owner could sign in to keep it; a `deleted` one gets none, so once it's gone Atlas can't show it and its purge is followed through Polis's API (`platform:read`). Tests: `lib/organization-deletion.test.ts`, Pistis's `test/oidc.e2e-spec.ts`, and the browser suite's Settings step (`e2e/browser/management.pw.ts`: deleting, then keeping it).

## The API and events

| Who | Route or event | |
|---|---|---|
| Pistis | `DELETE /v1/users/{userId}` (`platform:manage`), and the account page's own form (`/account`) | Erase an account; `409 SOLE_OWNER` |
| Pistis | `user.deleted` (`userId`) | Polis, Kerykes |
| Polis | `POST /v1/organizations/{id}/delete`, `…/cancel-deletion` (`org:delete`) | `organization.deletion-requested`, `organization.deletion-cancelled`, then `organization.deleted` |
| Polis | `DELETE /v1/organizations/{id}/projects/{projectId}` (archived ones) | `project.deleted` |
| Polis | `GET /v1/organizations/{id}/deletion` | The deletion's state and each service's purge |
| Every service | `tenant-purge.completed` (`organizationId`, `projectId`, `service`) | Polis |

`org:delete` is a new permission, held by owners only and people only (Krepis's table). Deleting needs the person's fresh sign-in (`auth_time` within 5 minutes, `mfa.md`, Fresh sign-in), checked by Polis; the organization's slug (`confirmSlug`) stays, against deleting the wrong one.

## Build order

1. **Krepis's purge machinery and `organization.deleted`**: `TenantPurgeModule`, `tenant-purge.completed`; Polis's `deleting` state, grace period, poller and tombstone; each service's organization purge with an e2e test (a seeded organization, the event, nothing left).
2. **Projects**: `project.deleted` and each service's project purge, Atlas's button on an archived project.
3. **Erasing accounts**: Pistis's tombstone, `DELETE /v1/users/{id}`, the account page, `user.deleted`; Polis's and Kerykes's handlers; "Deleted user" in Iris and Atlas; the notification to an organization's admins.
4. **Atlas**: Delete this organization (and cancelling it), the deletion's progress.

## Decisions

The open questions, answered as proposed (2026-12-27):

1. **The grace period:** per deployment, `ORGANIZATION_DELETION_GRACE_DAYS`, 30 by default.
2. **Persons on account erasure:** left to the organization.
3. **The audit log on account erasure:** the sub stays until the entry's retention ends.
4. **An export before deleting:** its own design, `export.md` (2026-12-31), built: owners export the organization's data from Atlas's Settings, and the deletion form points to it as the organization's only copy.
