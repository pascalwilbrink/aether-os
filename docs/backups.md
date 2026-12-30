# Backups and restore

Status: **design** (2026-12-29); **steps 1 to 4 built** (Postgres, Loculus's files and OpenBao's snapshots backed up on both of Faber's targets, `RESTORE.md` and the drill's script `drill.sh` written by `faber generate`, and the erasure ledger: Pistis's and Polis's erasures written to the bucket by Krepis's `ErasureLedgerModule`), not yet run against a real deployment. **(Proposal)** marks what to confirm.

How a deployment of Aether-os keeps copies of what it can't rebuild, and how a person brings it back. Read with `../faber/CLAUDE.md` (the platform Faber deploys), `deletion.md` (what erasure promises) and `events.md` (the outbox and inbox a restore relies on).

## What holds state

| What | Holds | Backed up? |
|---|---|---|
| **Postgres** (one instance or CloudNativePG cluster, a database per service) | Everything the services own: organizations, users, agents, tasks, knowledge, audit log, outboxes and inboxes | **Yes** (step 1) |
| **Loculus's storage** (RustFS, one bucket) | Files: uploads, file artifacts, recordings, Episteme's attachments, Archeion's packages | **Yes** (step 1) |
| **OpenBao** | Tenants' secrets (provider keys, the GitHub App, tool credentials, routine tokens) and the platform's own | **Yes** (step 2) |
| RabbitMQ | Messages in flight | No: rebuilt empty, and the outboxes resend (Restoring) |
| OPA's bundle cache, LiveKit, Echo, Hephaestus's sandboxes and clones, Traefik's certificates | Copies or work in progress | No: fetched, made or issued again |
| Pulumi's state | The deployment's resources | Pulumi Cloud's own |
| Repositories | Code agents wrote | GitHub |

## Decisions

| Question | Decision |
|---|---|
| **Where** (Proposal) | **Off the platform**: one S3-compatible bucket at another provider or account than the deployment (`aether:backup`), never the platform's own RustFS, so losing the host, the cluster or the account doesn't lose the backups. The bucket has **versioning** on, and **Object Lock** (governance mode) for the retention period where the provider has it, so a compromised deployment can't delete its own backups. Its secret key is in OpenBao (`platform/backups/secret-access-key`) **and** kept offline with OpenBao's unseal keys: restoring OpenBao needs it before OpenBao runs. |
| **How long** (Proposal) | **35 days**, for everything (`aether:backup.retentionDays`). This is the longest any copy of erased data lives (`deletion.md`): an erased account or deleted organization is gone from every backup 35 days after it was erased. |
| **One point in time** | A restore brings the **whole platform** back to one moment: every service's database, the files and the secrets. Never one service alone (each keeps copies of others' data from their events: restoring Polis alone would leave every copy of its persons ahead of it), and never one organization (there's no per-tenant restore; an organization that lost data asks for it to be re-created, not restored). |
| **Postgres on Kubernetes** (Proposal) | CloudNativePG's **Barman** backups to the bucket: WAL archived continuously (`archive_timeout` 5 minutes) and a base backup daily (03:00 UTC), kept 35 days (`retentionPolicy`). Every service's database is in the one cluster and its one WAL, so a **point-in-time recovery** restores all of them to the same moment. Recovery point: **5 minutes**. |
| **Postgres on Docker** (Proposal) | A **`pg_basebackup`** of the whole instance every 6 hours (`aether:backup.intervalHours`), from a container beside Postgres, uploaded to the bucket and kept 35 days. One physical backup is one consistent moment across every database. No point-in-time recovery: the recovery point is the interval. (WAL archiving with WAL-G would give it; open question 2.) |
| **Files** (Proposal) | Loculus's bucket is **copied every hour** (`rclone sync`, a CronJob on Kubernetes, a container on Docker) into the backup bucket's `files/`. The backup bucket's versioning keeps what changed or was deleted, so a restore reads the files **as they were at the chosen moment** (`rclone --s3-version-at`). A file uploaded in the hour before that moment may not have been copied yet: its row comes back, its bytes don't (Open questions). |
| **OpenBao** (step 2, Proposal) | Its storage is **integrated storage** (Raft, one node) on both targets, so a consistent snapshot can be taken while it runs: `bao operator raft snapshot save` **hourly**, moved to the bucket's `openbao/` and kept for the retention period. The snapshot signs in with a policy that may read only `sys/storage/raft/snapshot` (`openbao-snapshot`, made by BOOTSTRAP.md): on Kubernetes a CronJob's own service account through Kubernetes auth, on Docker a periodic token at `platform/backups/openbao-token`. A snapshot is encrypted by OpenBao's own keys: it's useless without the unseal keys people keep offline, which is why both are needed to restore. Restoring: a fresh OpenBao, initialized and unsealed with throwaway keys, takes the snapshot (`snapshot restore -force`) and is then unsealed with the original keys. Nothing is deployed yet, so OpenBao starts on Raft; a deployment that ran on file storage moves with `bao operator migrate` (offline, once) before taking snapshots. |
| **RabbitMQ** | **Not backed up.** A restore starts it empty, so messages in flight at the chosen moment are lost from the broker. They aren't lost from the platform: each service's outbox keeps a published event for 7 days and each inbox remembers a handled one for 30 (Krepis), so the restore **marks the outbox rows published in the hour before the moment as unpublished**; the relays send them again and every consumer drops the ones it had already handled. |
| **Deletions after the moment** | A restore undoes what happened after its moment, **erasures included**, so it re-applies them afterwards: Pistis's `DELETE /v1/users/{id}` (`platform:manage`), and the owners ask again for an organization's deletion (open question 4) or delete a project again. An organization whose deletion was asked before the moment comes back `deleting` and is deleted when its grace period ends, as before. **The erasure ledger** (step 4, Proposal) says what to re-apply without reading the damaged databases: Pistis and Polis write each erasure they publish (`user.deleted`; `organization.deletion-requested`, `.deletion-cancelled`, `.deleted`, `project.deleted`) to the backup bucket's **`erasures/`**, one small JSON object of IDs per event (`<time>-<service>-<event>-<eventId>.json`: the event's ID, type, time, organization, project and payload, which for these events is IDs only), named by time so `rclone lsf` lists them in order and the restore takes those from the moment on (`RESTORE.md`, step 2). Krepis's `ErasureLedgerModule` writes it **inside the erasing transaction**, as the service emits its own event: a write the storage refuses rolls the erasure back (an erasure isn't done until it's recorded), and a retried transaction writes the same object again. The ledger has **its own key** (`aether:backup.ledgerAccessKeyId`, its secret at `platform/backups/ledger-secret-access-key`), which BOOTSTRAP.md asks to be allowed only to write under `erasures/`: never to read, list or delete the backups. Without that key there's no ledger, and the restore asks the damaged databases instead (a deleted project leaves no row there: only Mnemon's audit log has it). Requests are signed with AWS Signature Version 4 in Krepis (`s3-put.ts`, checked against AWS's own signer), no SDK. |
| **Restore drills** (Proposal) | A restore that's never been tried isn't a backup. **Monthly**, and after any change to how backups are taken, a person (or their scheduler) runs **`deploy/platform/drill.sh`**: it restores the newest backups into **throwaway copies beside the live platform**, never in its place, checks them (Restore drills), writes the result and the time it took (the data's recovery time) to the bucket's `drills/`, and removes the copies. **Yearly**, and after a large change, a person restores the whole platform into a separate stack following `RESTORE.md` and runs the e2e flow against it, which the script doesn't (it starts no services). |
| **Watching** (Proposal) | A backup that silently stops is found only by a restore. CloudNativePG reports the last successful backup and WAL archive on the cluster's status; on Docker, the backup container writes `latest.json` (the time and the backup's name) to the bucket after each upload. Who's told when it's older than twice the interval is open (question 5): nothing in the platform alerts people today. |

## Restoring

Faber writes **`deploy/platform/RESTORE.md`** with `faber generate`, for the target and the deployment's databases (its steps are the runbook; this is why each is there).

1. **Choose the moment.** After data loss or corruption, the last moment before it; after losing the host or cluster, the latest backup. Write it down in UTC: every step uses it.
2. **List the erasures since** from the ledger (above), or without one from the damaged databases while they can be read.
3. **Stop the services**, so nothing writes while the data is replaced (scale to zero, or stop their containers).
4. **OpenBao**, if it was lost: its newest snapshot before the moment, restored into a fresh OpenBao, then unsealed with the original keys.
5. **Postgres.** Kubernetes: a new CloudNativePG cluster bootstrapped from the bucket (`bootstrap.recovery`, `recoveryTarget.targetTime` the moment), which the platform then uses in place of the old one. Docker: the latest base backup taken before the moment, unpacked into a fresh volume for the Postgres container. Database roles and passwords come back with it.
6. **Files**: Loculus's bucket copied back from the backup bucket as it was at the moment (`rclone sync --s3-version-at <moment>`).
7. **RabbitMQ**: emptied (its queues deleted; the services declare them again when they start).
8. **The outboxes**: in every service's database, `UPDATE outbox SET published_at = NULL WHERE published_at > <moment> - interval '1 hour'`.
9. **Start the services**, in `faber list --order`. Their migrations run first as usual (a backup taken before a release comes back at its older schema and is brought forward).
10. **Re-apply the erasures** listed in step 2, in their order.
11. **Check** (Restore drills), and tell the organizations what was lost: what happened after the moment.

## Restore drills

**The script** (`deploy/platform/drill.sh`, written by `faber generate` for the target from the descriptors; Faber runs none of it): `BACKUP_PATH=<bucket>/<prefix> bash deploy/platform/drill.sh`, with `rclone`'s remote `backup` set up for the bucket (as `RESTORE.md`), `docker` or `kubectl`, and `sha256sum`.

- **Postgres.** Docker: the newest base backup (or the newest at or before `DRILL_MOMENT`), unpacked into a volume of its own and started as `aether-drill-postgres` **without a network**, from the live container's image. Kubernetes: a second CloudNativePG cluster, `aether-drill`, recovered from the live cluster's Barman store (`bootstrap.recovery`, `recoveryTarget.targetTime` with a moment), archiving nothing.
- **Every database** is there with its `migrations` table (its last migration reported), and its tables are counted beside the live ones: fewer rows are expected (what happened after the backup isn't in it), so a table with less than half the live rows, or missing, is a warning, not a failure.
- **Loculus's files:** a sample (`DRILL_FILES_SAMPLE`, 20) of those completed an hour before the backup, read from the bucket as they were then (`--s3-version-at`) and checked against the SHA-256 the restored database holds. One missing or different fails the drill.
- **OpenBao:** a fresh one (`aether-drill-openbao`, without a network on Docker) initialized with a throwaway key takes the newest snapshot; with `DRILL_UNSEAL_KEYS` (a file of the original keys, kept offline) it's unsealed with them, which proves the snapshot and the keys belong together. Without them, a warning.
- **The report** (each check `PASS`, `WARN` or `FAIL`, the recovery time, the result) goes to `backup:<path>/drills/<when>.txt`; the script exits 1 when a check failed. `DRILL_KEEP=1` leaves the copies to look at.

After a restore, drill or real:

- every service's `/health` is `200`, and its migrations have nothing pending;
- for each database, the row counts of its main tables are close to the live ones at the moment (a drill keeps the live deployment to compare with);
- a sample of Loculus's files is downloadable and matches its SHA-256;
- a person signs in, and the e2e flow (`pnpm --filter @aether-os/e2e flow`) passes against the restored stack.

## Build order

1. **Postgres and files on both targets** (built, Faber): `aether:backup`, the platform's backups (Barman and a `ScheduledBackup` on Kubernetes; `pg_basebackup` and an uploading container on Docker), the hourly copy of Loculus's bucket, the secret in BOOTSTRAP.md, and `RESTORE.md`. Not yet run against a real deployment.
2. **OpenBao's snapshots** (built, Faber): integrated storage (Raft) on both targets, an hourly snapshot to the bucket with an identity allowed only that, the policy in BOOTSTRAP.md, and its restore in `RESTORE.md`. Not yet run.
3. **Drills by script** (built, Faber: `drill.sh` for each target, tested against stand-ins for `docker` and `rclone`): the backups restored into throwaway copies and the checks above, from one command. Not yet run; the whole-platform drill with the e2e flow stays a person's.
4. **An erasure ledger** (built: Krepis's `ErasureLedgerModule` in Pistis and Polis, Faber's `ERASURE_LEDGER_*` variables and the ledger's own key, `RESTORE.md` reading it): the IDs Pistis erased and Polis deleted, written outside the databases (the backup bucket's `erasures/`), so a restore re-applies them without reading the damaged databases. Not yet run against a real bucket.

## Open questions

1. **Nothing has run.** Like the rest of Faber's platform (`../faber/CLAUDE.md`, open question 6), the backups are tested under Pulumi's mocks only. CloudNativePG's Barman options, rclone's flags and `pg_basebackup` over the platform's network are written from their documentation; the first drill will tell. CloudNativePG 1.26 moves Barman into a plugin (the in-tree `barmanObjectStore` this uses is deprecated there): moving to it is a later change.
2. **Docker's recovery point** is six hours. WAL archiving (WAL-G, or Barman's own tools in the Postgres image) would make it minutes, at the cost of a custom image. Worth it for a one-host deployment?
3. **Files newer than their copy:** a row restored from Postgres can point to a file the hourly copy hadn't reached. Copy more often, have Loculus copy each file to the backup bucket when it's completed, or accept it and have Loculus report such files as missing?
4. **An operator's organization deletion:** re-applying an organization deleted after the moment needs one of its owners today. Should Polis offer the operator `platform:manage` a way to delete an organization (as Pistis does for accounts)?
5. **Alerting:** who learns that a backup is late, and how (Kerykes has no platform operators to tell; Uptime Kuma isn't deployed)?
6. **OpenBao's recovery point** is an hour, against Postgres's five minutes on Kubernetes: a secret written in between (a provider key, a GitHub App installation's) is lost and must be entered again. More often, or acceptable?
7. **Drills:** the script's OpenBao step passes the original unseal keys on `bao operator unseal`'s command line, inside a throwaway container (on Docker without a network): visible to the host's process list while it runs. Acceptable, or should the drill ask for them at the terminal? On Kubernetes the drill's pods are in the platform's namespace and its network policies; a policy that keeps them from the bucket (the recovered cluster reads it) would need an exception. And who schedules the monthly drill (a CronJob, the operator's own scheduler)?
8. **Retention:** 35 days of daily backups, or also monthly ones kept longer (at the cost of erased data living as long)?
9. **The erasure ledger** (step 4): a key allowed only to write under `erasures/` is the provider's own policy (an IAM policy, a bucket policy, RustFS's or MinIO's policies), which BOOTSTRAP.md describes but can't check. Writing inside the erasing transaction makes an erasure fail while the bucket can't be reached (Polis's poller retries; a person's or operator's erasure answers `500` and is asked again): acceptable, or should the ledger be written by the outbox's relay instead, after the commit, at the cost of an erasure briefly unrecorded? The ledger's objects hold IDs only, but they're never deleted: expire them with the backups (a lifecycle rule on `erasures/` past the retention), which a restore never needs?
