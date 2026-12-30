<!-- Written by `faber generate` from every faber.yaml (../../faber/CLAUDE.md): don't edit it here. -->

# Restoring the platform

How to bring this deployment, on the **docker** target, back to one moment from its backups (`aether:backup`, `../../docs/backups.md`): every service's database, Loculus's files and OpenBao together, never one service or one organization alone. Backups are kept 35 days by default (`aether:backup.retentionDays`). Faber runs none of these steps.

You need: the backup bucket's credentials (kept offline with OpenBao's unseal keys, since OpenBao may be what was lost), the unseal keys themselves, and `rclone` with the remote `backup` set up for the bucket (`rclone config`).

The databases: `agora`, `archeion`, `episteme`, `ergon`, `hephaestus`, `initium`, `kairos`, `kerykes`, `kriterion`, `loculus`, `mnemon`, `pistis`, `polis`, `proxenos`, `pylon`, `seshat`, `synaxis`, `themis`.

1. **Choose the moment**, in UTC: the last moment before the data was lost or damaged, or the latest backup after losing the host or cluster. Every step below uses it (`$MOMENT`, e.g. `2026-12-29T10:00:00Z`).

2. **List what was erased since**: a restore brings it back. The erasure ledger (with `aether:backup.ledgerAccessKeyId`) has every account Pistis erased and every organization and project Polis deleted, or whose deletion was asked or cancelled, one object each, named by time; take those from the moment on:

   ```bash
   after=$(date -u -d "$MOMENT" +%Y%m%dT%H%M%S)
   rclone lsf backup:<bucket>/<prefix>erasures/ | awk -v after="$after" '$0 >= after' |
     while read -r name; do rclone cat "backup:<bucket>/<prefix>erasures/$name"; done > erasures.jsonl
   ```

   Each line is one erasure: its `eventType` (`user.deleted`, `organization.deletion-requested`, `organization.deletion-cancelled`, `organization.deleted`, `project.deleted`), `occurredAt` and the IDs (`payload`). Without a ledger, or to cross-check it, ask the damaged databases while they can still be read:

   ```bash
   docker exec -i aether-postgres psql -U postgres -d pistis -c "SELECT id FROM users WHERE status = 'deleted' AND deleted_at > '$MOMENT'"
   docker exec -i aether-postgres psql -U postgres -d polis -c "SELECT id, status FROM organizations WHERE deletion_requested_at > '$MOMENT'"
   ```

   (Projects deleted since leave no row: only the ledger, or Mnemon's audit log, has them.)

3. **Stop the services** (their containers: `docker stop` each `aether-<service>-<n>`), so nothing writes while the data is replaced. Leave OpenBao and RabbitMQ running.

4. **OpenBao**, only if it was lost (its data, or the whole host or cluster): its newest snapshot taken before the moment, restored into a fresh OpenBao. Initialize the fresh one (`bao operator init`, keys thrown away after), unseal it with those new keys, restore with the new root token, then it's the old OpenBao: unseal it with the **original** keys kept offline.

   ```bash
   rclone lsf backup:<bucket>/<prefix>openbao/   # pick the newest before $MOMENT
   rclone copy backup:<bucket>/<prefix>openbao/<name> .
   docker cp <name> aether-openbao:/tmp/openbao.snap
   docker exec -it aether-openbao bao operator raft snapshot restore -force /tmp/openbao.snap   # BAO_TOKEN: the fresh one's root token
   docker exec -it aether-openbao bao operator unseal   # once per original key
   ```

5. **Postgres**: the newest base backup taken before the moment (each is named for when it started), unpacked into an empty data volume:

   ```bash
   rclone lsf backup:<bucket>/<prefix>postgres/   # pick the newest name before $MOMENT
   rclone copy backup:<bucket>/<prefix>postgres/<name> ./base
   docker stop aether-postgres aether-postgres-backup
   docker run --rm -v aether-postgres:/data -v "$PWD/base:/base:ro" alpine sh -c 'find /data -mindepth 1 -delete && tar -xzf /base/base.tar.gz -C /data && mkdir -p /data/pg_wal && tar -xzf /base/pg_wal.tar.gz -C /data/pg_wal && chown -R 999:999 /data'
   docker start aether-postgres aether-postgres-backup
   ```

   The data comes back as it was when that backup was taken (no point-in-time recovery on Docker), roles and passwords with it.

6. **Loculus's files**, as they were at the moment (the backup bucket keeps every version for the retention period):

   ```bash
   rclone sync backup:<bucket>/<prefix>files files:loculus --s3-version-at "$MOMENT"   # files: Loculus's storage
   ```

7. **RabbitMQ**: empty it (the services declare their queues again when they start): `docker exec aether-rabbitmq rabbitmqctl list_queues -q name | xargs -r -n1 docker exec aether-rabbitmq rabbitmqctl delete_queue`.

8. **Send the last hour's events again**: in every database, mark the outbox's recently published events as unpublished; the services' relays send them again and every consumer drops the ones it had already handled (inboxes remember 30 days):

   ```bash
   for db in agora archeion episteme ergon hephaestus initium kairos kerykes kriterion loculus mnemon pistis polis proxenos pylon seshat synaxis themis; do
     docker exec -i aether-postgres psql -U postgres -d "$db" -c "UPDATE outbox SET published_at = NULL WHERE published_at > timestamptz '$MOMENT' - interval '1 hour'"
   done
   ```

9. **Start the services** in the order `faber list --order` prints (`docker start`, or `pulumi up` in each); their migrations run first, bringing an older schema forward.

10. **Re-apply the erasures** of step 2, in their order: each `user.deleted` with Pistis's `DELETE /v1/users/{userId}` (a platform token with `platform:manage`); an organization deleted since whose deletion was asked before the moment comes back `deleting` past its grace period, and Polis deletes it again by itself; one whose deletion was asked since (and not cancelled after) is asked again by its owners, with a new grace period (`../../docs/backups.md`, open question 4); each `project.deleted` by an owner or admin, archiving the project and deleting it again (Atlas). Every service then purges what it held for them again. Re-applying writes them to the ledger again, which is harmless.

11. **Check** it: every service's `/health` answers `200`; the main tables' row counts are close to what they were; a few of Loculus's files download and match their SHA-256; a person signs in. Then tell the organizations what happened after the moment and is lost. Record the date and how long it took.

## Drills

Monthly, and after any change to how backups are taken, run the drill (`drill.sh`, beside this file): it restores the newest backups into throwaway copies beside the live platform (containers named `aether-drill-*`, without a network), checks every database, a sample of Loculus's files and OpenBao's snapshot, writes the result and the time it took to the bucket's `drills/`, and removes the copies. It exits 1 when a check failed.

```bash
BACKUP_PATH=<bucket>/<prefix> DRILL_UNSEAL_KEYS=<a file with the original keys> bash deploy/platform/drill.sh
```

It doesn't start the services: once a year, or after a large change, restore into a separate stack following the steps above, and run the e2e flow against it (`pnpm --filter @aether-os/e2e flow`).
