# Exporting an organization's data

**Status:** design (2026-12-31); steps 1 to 5 built (Krepis's `TenantExportModule`, `org:export`, Polis's exports with its own part; every service writing its part, each with the schema test and an e2e test; Loculus's file bytes in zips of their own; Atlas's Settings section, Kerykes's two notifications; the browser suite asking for an export, following it and downloading it). It answers the last item of `deletion.md` (Decisions 4: "an export before deleting: later, its own design") and the line in `missing.md` (Deletion: what's left).

An organization that leaves Aether-os has to be able to take its data with it, and one that deletes itself should be able to keep a copy first. Today it can't: each service holds its part under the organization's ID, and nothing gathers it. This design gathers it the way the purge deletes it (`deletion.md`, Built so far): Polis asks, every service does its part from the same event, reports back, and Polis puts the answers together.

## What an export is

- **A snapshot of everything the organization owns, for people to read and other systems to load:** every row every service keeps for the organization, and the bytes of its files. It is **not a backup**: it can't be restored into Aether-os (there's no import, below), and it isn't one point in time across the platform (each service's part is consistent on its own; `backups.md` is the platform's own restore).
- **The organization's, not a person's.** Members' own accounts (Pistis's users, sign-ins, second factors) belong to them, not to the organization, as for erasure (`deletion.md`, the table at the top): what the export says about people is what the organization itself holds, its persons, memberships and the names it shows in Atlas.
- **Never secrets.** Nothing from OpenBao, and no hashes of anything that grants access (password credentials, API keys, tokens, webhook and bot secrets). Where the organization had a secret, the export says so without it: the model key's provider and its last four characters, a tool server's authentication kind and hint, the Recall.ai connection's region.

## Asking, and who may

- The organization's **owners**, in Atlas (Settings, **Export the organization's data**, beside Delete this organization), and only people: a new permission `org:export`, held by owners only and refused to service accounts and sessions, as `org:delete` is (Krepis's table). It needs a fresh sign-in (`@RequireRecentSignIn(300)`, `mfa.md`, Fresh sign-in): an export is everything the organization has, and a stolen session shouldn't be enough to take it.
- **Polis:** `POST /v1/organizations/{organizationId}/exports` (`org:export`; `Idempotency-Key`) creates an export (`requested`) and publishes `organization-export.requested` (`exportId`, `organizationId`, `requestedBy`). `GET …/exports` (newest first) and `GET …/exports/{exportId}` (`org:export`): its status, each service's part as it reports, and once it's ready, the download.
- **When:** while the organization is `active`, `suspended` or `deleting` (the grace period is when it's needed most: Atlas's deletion form suggests exporting first). Not once it's `deleted`: the purge has started, and an export started before is cancelled (`organization-export.cancelled`, `reason: organization-deleted`).
- **Limits:** one export running per organization at a time (`EXPORT_IN_PROGRESS`), at most three a day (`ORGANIZATION_EXPORTS_PER_DAY`, Krepis's rate limits as `organizations.export`).
- **Writes go on** while it runs. Each service reads its part in one snapshot, so a part is consistent; a change made between two services' snapshots shows in one and not the other. Owners who want it still can suspend the organization first.

## Each service's part

**Krepis** gives every service the machinery, as it does for the purge: a `TenantExportModule.forRoot(options)`, imported by every service in `ORGANIZATION_EXPORTING_SERVICES` (by default the same list as `ORGANIZATION_PURGING_SERVICES`, plus Polis itself).

- **Which rows:** the same as the purge's, found the same way (`TenantPurger`'s discovery, shared): every table with an `organization_id` column, those reached from one through foreign keys or the service's declared `references`, the `organizationColumns` and `tableColumns` it already declares; never `inbox`, `outbox`, `migrations`, `access_changes`, `rate_limit_windows`, nor what `exclude` names. A new table with an `organization_id` is exported without anyone remembering to, as it's purged.
- **Which columns:** all, but those the service names in `exportExclude` (`{ table, columns }`, or a whole table) and those Krepis leaves out by name for every service (`*_hash`, `*_secret`, `*_token`, `password*`, `credential*`). A test in Krepis runs on every service's migrated schema (as the purge's does) and fails when a column with such a name isn't left out, or one left out by name isn't a secret (then it's named in `exportInclude`, deliberately). The list per service, for the first build:
  - **Pistis:** the organization's service accounts, their API keys (name, prefix, scopes, `projectId`, `agentIds`, created, last used, disabled; never `key_hash`), its sign-in and failed sign-in events (IDs only, as Mnemon has them). Not its users.
  - **Polis:** the organization, departments, persons (with their names and addresses: the organization's own records), teams, projects, memberships (the user's `sub`, with the name and address from Polis's copy of users at the time, as Atlas shows them), invitations (the invited address, role, status; never the token's hash), agent placements.
  - **Proxenos:** installations, repositories, links, pull requests, webhook deliveries' headers without their payloads (GitHub's, not the organization's, and large), the Recall.ai connection without its key.
  - **Pylon:** model keys' metadata (provider, last four, who and when), budgets, usage (every metered call, without prompts: Pylon keeps none).
  - **Hephaestus:** tasks, executions, artifacts, activity (as retained), reviews, templates, sessions and their messages, tool servers (URL, authentication kind, the credential's hint), routine runs without their report tokens.
  - Every other service: all its rows, nothing left out but what the rule above catches.
- **How it's read:** from `organization-export.requested` (each service subscribes, `TENANT_EXPORT_SUBSCRIPTIONS`), in one read-only `REPEATABLE READ` transaction, table by table in batches of a thousand ordered by primary key, so memory stays flat. Rows are written as **JSON Lines**, one file per table (`<table>.jsonl`: columns by their database names; `timestamptz` as ISO 8601 in UTC, `jsonb` as JSON, `bytea` base64, `uuid` and `numeric` as strings), streamed into a zip (`<service>.zip`, with `manifest.json`: the service, its latest migration's name, each table's columns and row count, when the snapshot was taken).
- **Where it goes:** **Loculus**, as an organization file (`/v1/organizations/{id}/files`, the service's own token with `files:manage`, `files.md`): declared with its size and SHA-256 once the zip is written to a temporary file, uploaded to the signed `PUT`, completed. Krepis gains the client for that (`OrganizationFiles`, from Loculus's contract), since most services don't call Loculus today; `LOCULUS_URL` becomes a variable of every exporting service.
- **Then:** `tenant-export.completed` (`exportId`, `service`, `fileId`, `sha256`, `sizeBytes`, rows per table) or `tenant-export.failed` (`exportId`, `service`, `reason`), in the same way `tenant-purge.completed` is published. The work is idempotent on the export's ID: a redelivered event finds the part it already uploaded (by name, `export-<exportId>-<service>.zip`) and reports it again.
- **What isn't rows** (a local event `krepis.tenant-export`, as `TENANT_PURGE` is for the purge): **Loculus** adds the bytes of the organization's files, project files and the organization's own, in parts of at most 2 GiB (`export-<exportId>-loculus-files-<n>.zip`, `files/<projectId or organization>/<fileId>/<fileName>`, each file's ID, SHA-256 and size in the part's manifest, so the rows elsewhere that name a file ID find it), read from storage and streamed into each zip. **Seshat** leaves out embeddings (`embedding` vectors: large, and made again from the passages by any reader). Nobody else has anything outside its rows.

## Putting it together

- **Polis** follows the parts (`organization_export_parts`: export, service, status, file, checksum, size, rows) as `tenant-export.*` arrive, and once every service in `ORGANIZATION_EXPORTING_SERVICES` has reported, writes the export's own `manifest.json` (the export's ID, the organization's ID and slug, who asked and when, each part's file, checksum, size and service, when each snapshot was taken, the format's version `1`) as one more organization file, marks the export `ready` and publishes `organization-export.ready`.
- **A service that fails or doesn't report within `ORGANIZATION_EXPORT_TIMEOUT_HOURS` (24):** the export becomes `failed` with the parts that did report listed (`organization-export.failed`, the services missing). Its parts are deleted at once; the owner asks again. A partial export is never offered as a whole one.
- **Downloading** (`GET …/exports/{exportId}/download`, `org:export`, the fresh sign-in again): the manifest and every part, each with a fresh signed download URL from Loculus (Polis's own token with `files:manage`, 15 minutes), never stored. Each download is published (`organization-export.downloaded`, who, the export) so it's in the audit log.
- **Expiry:** an export's files are deleted from Loculus 7 days after it's ready (`ORGANIZATION_EXPORT_RETENTION_DAYS`), by Polis's poller, and it becomes `expired` (`organization-export.expired`). Its row stays as the record of who exported what and when.
- **The purge** deletes exports with everything else: their parts are the organization's files in Loculus, and Polis's export rows have its `organization_id`.

## Telling people

- **Kerykes:** `organization_export_ready` to whoever asked (in the inbox and by email, linking to Atlas's Settings), and `organization_export_failed` likewise. The email names the export and when it expires, never a link to the files.
- **Mnemon** records every `organization-export.*` event, so the audit log shows each request, failure, download and expiry.
- **Atlas** (Settings): **Export the organization's data** for owners (admins read that only owners can), the latest exports with their status, size and expiry, a part list while it runs (as the purge's progress is shown), and **Download** (the manifest and parts as links, each opened in turn; or one by one). Atlas's deletion form says that an export is the only copy the organization will have, and links to it.

## The format, for readers

- A **directory of zips**, not one archive: parts are made by different services and the file bytes can be large; the manifest ties them together and every part's checksum is in it.
- Each service's tables are its own schema: the export documents them by the service's migration name and each table's columns, not by a stable public schema. A reader that loads them somewhere else works from the manifest. A **stable, documented format** (per resource, as the APIs' responses are) is the next step if organizations need one: it would come from the services' API mappers rather than their tables.
- IDs are kept as they are, so references between services' tables (an artifact's `fileId`, a task's `agentVersionId`, an assignment's `personId`) can be followed across parts.

## Security

- Everything the organization has is in an export, so: owners only, people only, a fresh sign-in for asking and for downloading, signed URLs that live 15 minutes, every download recorded, files deleted after 7 days.
- The leave-out rule (column names, the schema test, each service's `exportExclude`) is what keeps secrets out; adding a column that holds one without a matching name is caught only by review. The schema test lists every exported column of every service in a snapshot file (`export-columns.snap`), so a new one shows in the pull request that adds it.
- Erased people stay erased: an export reads Polis's copy of users as it is, so a tombstone exports as a tombstone (`deletion.md`, Accounts).

## API and events

| Who | Route or event | |
|---|---|---|
| Polis | `POST /v1/organizations/{id}/exports` (`org:export`, fresh sign-in, `Idempotency-Key`) | `organization-export.requested`; `EXPORT_IN_PROGRESS`, `ORGANIZATION_DELETED` |
| Polis | `GET …/exports`, `GET …/exports/{exportId}` (`org:export`) | Status and parts |
| Polis | `GET …/exports/{exportId}/download` (`org:export`, fresh sign-in) | Signed URLs; `organization-export.downloaded` |
| Every exporting service | `tenant-export.completed`, `tenant-export.failed` | Polis |
| Polis | `organization-export.ready`, `.failed`, `.expired`, `.cancelled` | Kerykes, Mnemon |

`org:export` is new (owners only, people only, Krepis's table); `contracts/polis.openapi.yaml` and `polis.asyncapi.yaml` get the routes and events, every exporting service's AsyncAPI `tenant-export.*`.

## Build order

1. **Krepis and Polis:** `TenantExportModule` (discovery shared with the purge, the column rule, JSON Lines into a zip, `OrganizationFiles` to Loculus, `tenant-export.*`), `org:export`; Polis's exports, parts, manifest, timeout, expiry and download, with Polis exporting its own part; the schema test on Polis.
2. **Every service:** the module imported, `exportExclude` written, the schema test and its snapshot on every migrated schema, an e2e test per service (a seeded organization, the event, a part whose rows match and whose columns have no secrets).
3. **Loculus's file bytes** (Seshat's embeddings are left out already, step 2).
4. **Atlas, Kerykes and Mnemon:** the Settings section, the download, the deletion form's pointer; the two notifications; the audit entries (nothing to build in Mnemon beyond the events).
5. **The browser suite:** asking for an export, following it, downloading it (`e2e/browser/management.pw.ts`).

## Decided while building step 1

- **Rows:** read in storage order (`ctid`, 1,000 at a time) in one `REPEATABLE READ`, `READ ONLY` transaction with the time zone set to UTC, so a part is one point in time; `bytea` comes out as `\x` hex. Left out by the column rule (`SECRET_COLUMN`: `hash`, `secret`, `token`, `password`, `credential(s)` and `private_key` as words of a column's name), by `exportExclude` (tables, or a table's columns) and kept against the rule only by `exportInclude`.
- **Files Loculus can't list:** a part reported twice (a redelivered request written again), late for a stopped export, or the files of an export that failed, was cancelled or expired, go to a queue (`organization_export_file_deletions`) that Polis's poller works through, backing off up to 6 hours.
- **Polis's own token for Loculus:** a Pistis client of its own, `polis` (`files:manage`), with `LOCULUS_URL` and `PISTIS_CLIENT_SECRET`; without them its part fails `files-not-configured`.
- **A part over Loculus's limit** (`FILE_MAX_BYTES`) fails `too-large`; Loculus being down is retried (the event stays in the queue; Polis's claim on its own part times out after an hour).
- **Polis's part** is written by its poller (`ORGANIZATION_EXPORT_INTERVAL_MS`), not from its own event, with a `members` extra (memberships with the name and address of Polis's copy of users). Polis's own export tables and `organization_purges` aren't in it.
- **Which services Polis waits for:** `ORGANIZATION_EXPORTING_SERVICES`, every service but Polis by default (step 2); `ORGANIZATION_EXPORT_TIMEOUT_HOURS` (24), `ORGANIZATION_EXPORT_RETENTION_DAYS` (7).
- **The limit of three a day** is the rate limit `organizations.export` (`RATE_LIMITS` changes it).
- **The download** answers the manifest (`export-<id>-manifest.json`) and each part with its checksum, size and signed URL, and the earliest of their expiries.

## Decided while building step 2

- **Every service imports the module** with the purge's own options (one `TENANT_ROWS` constant in each `app.module.ts`, so the export reads exactly what the purge would delete) and its `exportExclude`, subscribes to `organization-export.requested` (`TENANT_EXPORT_SUBSCRIPTIONS`; Mnemon already binds all of Polis's events) and publishes `tenant-export.*` (`TENANT_EXPORT_EVENTS`).
- **Its own token for Loculus:** `organizationFilesFromEnv` (Krepis) makes `LoculusOrganizationFiles` from `LOCULUS_URL` (`zExportEnv`) and the service's Pistis client with `files:manage`, or `UnconfiguredOrganizationFiles` without them (the part fails `files-not-configured`). Every service's client has `files:manage` now, Initium and Mnemon have clients of their own (`initium`, `mnemon`), and every `faber.yaml` calls Loculus. Two exceptions: **Pistis** signs its own token (`SignedServiceTokens`, `sub: pistis`, `files:manage`), as it does for Polis; **Loculus** keeps its part without calling itself (`LocalOrganizationFiles`: declared, uploaded to the storage's signed `PUT` and completed as Loculus itself).
- **Organization files in a suspended organization:** Loculus takes them (only a project's files are refused while the organization is suspended), so a suspended organization can still be exported; they're platform services' files, and each service decides for itself.
- **What's left out, beside the name rule:**
  - Proxenos: a webhook delivery's `payload` (GitHub's body, as sent; the delivery itself is kept).
  - Seshat: `knowledge_embeddings` and the chunks' `tsv` (made from the text, which is exported).
  - Pistis: API keys' `key_hash` (by the name rule); users aren't the organization's and have no `organization_id`, so they aren't in it.
  - Pylon: nothing; a model key is its provider, scope and `hint` (the key is in OpenBao).
  - Hephaestus: routine runs' `report_token_hash` (by the name rule); a tool server's `credential_hint`, `credential_updated_by` and `credential_updated_at` are kept against the rule (`exportInclude`): they say there is a credential, not what it is.
- **The tests** (`test/organization-export.e2e-spec.ts` in every service): a row seeded in the service's main table for the organization and one for another (Krepis's `seedRow`, which fills the required columns with values their checks accept), Polis's event through the inbox, and the part read back (`exportOrganizationPart`: `CapturedOrganizationFiles` in every test app, Loculus's own storage in Loculus's): the organization's row and not the other's, no column named like a secret but those kept on purpose, and the schema test's snapshot (`exportColumnsSnapshot`, `test/export-columns.snap`), which also fails when an `exportExclude` or `exportInclude` names a table or column that isn't there.

## Decided while building steps 3 and 4

- **File bytes beside the rows, through Krepis:** a service adds files with `run.addFiles(name, files)` on `krepis.tenant-export` (each an `ExportFile`: its path in the zip, its size, `open()` for its bytes or null when they're gone, and what the manifest says of it). Krepis writes them into zips of their own after the part's rows (`writeFileParts`: stored, not deflated; at most `filePartMaxBytes`, 2 GiB, a file larger than that alone in its zip; one zip on disk at a time), each with a `manifest.json` (`format`, `service`, `exportId`, `organizationId`, `files` (the set's name), `part`, then every file's `path`, `sizeBytes` and `sha256` as read, beside the service's own fields, and `missing`: files whose bytes were gone). They're named `export-<exportId>-<service>-<name>-<n>.zip` and kept in Loculus like the part, and `tenant-export.completed` gains `files` (each zip's file, name, SHA-256 and size; the contract 0.2.0). A file over 4 GiB can't go in a zip without ZIP64, which the writer doesn't write: the part fails `too-large`. When anything fails after a zip was kept, the part's files kept so far are deleted before it's reported.
- **Loculus's** (`FileExport`): every `available` file of the organization, its projects' and its own, read a page at a time from its rows as the zips are written and streamed from storage (`ObjectStorage.read`), at `files/<projectId or organization>/<fileId>/<fileName>` (separators and control characters replaced, no leading dots), each described by its `fileId`, `projectId`, `fileName` and `contentType`. Pending files are left out, and so are earlier exports' parts (the organization's own files named `export-<uuid>-…`).
- **Organization files' own limit:** an export's zips are larger than `FILE_MAX_BYTES` (100 MiB, a project's files), so organization files, only ever platform services' own (`files:manage`), have `ORGANIZATION_FILE_MAX_BYTES` (3 GiB, under S3's 5 GiB for one `PUT`). A service's rows' part larger than that still fails `too-large`.
- **Polis** keeps each part's extra zips (`organization_export_parts.files`, migration `OrganizationExportPartFiles`), counts them in the export's size, lists them in the part's view and in the manifest, signs them in the download after their part's zip (same `service`), and deletes them with the export (expiry, failure, a duplicate part).
- **Kerykes:** `organization_export_ready` and `organization_export_failed` to whoever asked, while they hold `org:export`, once per export (`organization-export:<id>:ready`, `:failed`), emailed, linking to Settings: the ready one says how large it is and until when, the failed one which services, never a link to the files (migration `OrganizationExportNotifications`).
- **Atlas's Settings:** for owners, the latest five exports (when asked, where each stands, the size and the day it expires), each service's part while one is written, **Download** for a ready one (a Server Function asking Polis for the signed links when pressed, so they're never in the page before, and asking for a fresh sign-in first when Polis wants one, as deleting does), and **Export the organization's data** (refused while one is being written; the form carries its own `Idempotency-Key`, so sending it twice asks once); admins read that only owners export. The deletion form says an export is the only copy the organization will have and links to it (`#export`).
- **Mnemon:** nothing to build: it records every `organization-export.*` and `tenant-export.*` event already.

## Decided while building step 5

- **The browser test** (`e2e/browser/management.pw.ts`, after the organization is kept): the owner asks for an export on Settings, confirming it's them on Pistis's form when Polis asks for a fresh sign-in, waits (reloading) until it's ready, presses **Download**, fetches the manifest from its signed link and checks it names the organization, then fetches Polis's part and checks its SHA-256 against the manifest's.
- **The Flow workflow** runs only some services, so Polis waits only for theirs there (`POLIS__ORGANIZATION_EXPORTING_SERVICES`, `EXPORTING_SERVICES` in `flow.yml`); without it the export would wait for services that never answer and time out after a day.

## Decisions to make

Proposed answers, to agree before building:

1. **Members' names and addresses:** included, from Polis's copy of users, because the organization already sees them in Atlas and holds them as its persons. (Alternative: subs only, and the persons' own records.)
2. **One archive or parts:** parts with a manifest (above), since services make them separately and files can be large.
3. **The format:** the services' own tables as JSON Lines, documented by their migration names (above), and a stable per-resource format only if asked for.
4. **An import:** not now. Moving an organization between deployments of Aether-os would need it, with IDs kept and every service's checks run; its own design when someone needs it.
5. **Exporting a project alone:** not now; the same machinery with `projectId` (as the purge has `purgeProject`) when asked for.
6. **Retention:** 7 days after it's ready, per deployment.
