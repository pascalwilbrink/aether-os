import type { TargetName } from './components/model.js';

/**
 * `deploy/platform/drill.sh` (../../docs/backups.md, Restore drills): the
 * restore drill as one command, for the target. It restores the newest
 * backups (or those before `DRILL_MOMENT`) into throwaway copies beside the
 * live platform, never in place of it: Postgres (a container from the base
 * backup on Docker, a CloudNativePG cluster recovered from Barman on
 * Kubernetes) and OpenBao (a fresh one that takes the snapshot). Then it
 * checks them: every database there with its migrations table, its tables'
 * rows against the live ones, a sample of Loculus's files from the backup
 * bucket against their SHA-256, OpenBao unsealed with the original keys
 * when given. It writes the results and the time it took (the data's
 * recovery time) to the bucket's `drills/`, and removes the copies.
 *
 * Faber runs none of it: a person (or their scheduler) does, with `rclone`
 * set up for the bucket as RESTORE.md says.
 */
export interface DrillScriptOptions {
  target: TargetName;
  databases: string[];
  /** Loculus's files are backed up (the platform has storage). */
  files: boolean;
  /** Docker: the images to use when the live containers aren't on this host. */
  images: { postgres: string; openbao: string };
}

export function drillScript(options: DrillScriptOptions): string {
  const docker = options.target === 'docker';
  return [
    common(options),
    docker ? dockerParts(options) : kubernetesParts(),
    checks(options),
    '',
  ].join('\n');
}

/** OpenBao's configuration in the drill: Raft, reached only from inside. */
const DRILL_OPENBAO_CONFIG = JSON.stringify({
  storage: { raft: { path: '/openbao/file', node_id: 'openbao-0' } },
  listener: { tcp: { address: '127.0.0.1:8200', tls_disable: true } },
  api_addr: 'http://127.0.0.1:8200',
  cluster_addr: 'http://127.0.0.1:8201',
  disable_mlock: true,
  ui: false,
});

function common({ target, databases }: DrillScriptOptions): string {
  return `#!/usr/bin/env bash
# Written by \`faber generate\` from every faber.yaml (../../faber/CLAUDE.md): don't edit it here.
#
# The restore drill (../../docs/backups.md, Restore drills) on the ${target} target:
# restores the newest backups into throwaway copies beside the live platform,
# checks them, writes the result to the bucket's drills/ and removes the copies.
#
#   BACKUP_PATH=<bucket>/<prefix> bash deploy/platform/drill.sh
#
# Needs rclone with the remote \`backup\` set up for the bucket (as RESTORE.md),
# ${target === 'docker' ? "docker on the platform's host (or another one with the bucket's credentials)" : "kubectl for the platform's cluster"} and sha256sum.
#   DRILL_MOMENT          restore to this moment (UTC, 2026-12-29T10:00:00Z) instead of the newest
#   DRILL_FILES_SAMPLE    how many of Loculus's files to check (20)
#   DRILL_UNSEAL_KEYS     a file with OpenBao's original unseal keys, one a line (optional)
#   DRILL_KEEP=1          leave the copies running, to look at them${
    target === 'kubernetes'
      ? `
#   DRILL_NAMESPACE       the platform's namespace (aether)
#   DRILL_STORAGE         the recovered cluster's volume (20Gi)
#   DRILL_TIMEOUT         seconds to wait for its recovery (3600)`
      : ''
  }
set -euo pipefail

: "\${BACKUP_PATH:?set BACKUP_PATH to the backup bucket and its prefix, e.g. aether-backups/prod/}"
P="\${BACKUP_PATH%/}"
MOMENT="\${DRILL_MOMENT:-}"
SAMPLE="\${DRILL_FILES_SAMPLE:-20}"
DATABASES=(${databases.join(' ')})

WORK=$(mktemp -d)
STARTED=$(date -u +%Y%m%dT%H%M%SZ)
START_SECONDS=$(date +%s)
REPORT="$WORK/report.txt"
FAILED=0
pass() { echo "PASS $*" | tee -a "$REPORT"; }
warn() { echo "WARN $*" | tee -a "$REPORT"; }
fail() { echo "FAIL $*" | tee -a "$REPORT"; FAILED=1; }
note() { echo "     $*" >> "$REPORT"; }
need() { command -v "$1" > /dev/null || { echo "drill: needs $1" >&2; exit 2; }; }
need rclone
need sha256sum

LIMIT=""
if [ -n "$MOMENT" ]; then LIMIT=$(date -u -d "$MOMENT" +%Y%m%dT%H%M%SZ); fi
# The newest backup in a folder of the bucket whose name matches, taken at or
# before the moment (names carry when they were taken, in UTC).
newest() {
  rclone lsf "backup:$P/$1" | sed 's:/$::' | grep -E "$2" | sort |
    awk -v limit="$LIMIT" '{ at = $0; sub(/^openbao-/, "", at); sub(/\\.snap$/, "", at); if (limit == "" || at <= limit) print }' |
    tail -n 1
}

echo "drill $STARTED, ${target}, backup:$P, moment \${MOMENT:-the newest backups}" > "$REPORT"
`;
}

function dockerParts({ images }: DrillScriptOptions): string {
  return `need docker
# The live containers' images, when they run here; else the platform's.
image() { docker inspect -f '{{.Config.Image}}' "$1" 2> /dev/null || echo "$2"; }
PG_IMAGE=$(image aether-postgres ${images.postgres})
BAO_IMAGE=$(image aether-openbao ${images.openbao})
LIVE=0
if [ "$(docker inspect -f '{{.State.Running}}' aether-postgres 2> /dev/null)" = true ]; then LIVE=1; fi
for name in aether-drill-postgres aether-drill-openbao; do
  if docker inspect "$name" > /dev/null 2>&1; then echo "drill: $name is left from an earlier drill: docker rm -f $name; docker volume rm -f aether-drill-postgres" >&2; exit 2; fi
done

cleanup() {
  if [ "\${DRILL_KEEP:-}" = 1 ]; then
    echo "kept: the containers aether-drill-postgres and aether-drill-openbao, the volume aether-drill-postgres, $WORK"
  else
    docker rm -f aether-drill-postgres aether-drill-openbao > /dev/null 2>&1 || true
    docker volume rm -f aether-drill-postgres > /dev/null 2>&1 || true
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

# 20261229T030000Z as 2026-12-29T03:00:00Z.
iso() { echo "$1" | sed -E 's/^([0-9]{4})([0-9]{2})([0-9]{2})T([0-9]{2})([0-9]{2})([0-9]{2})Z$/\\1-\\2-\\3T\\4:\\5:\\6Z/'; }

pg_drill() { docker exec -i aether-drill-postgres psql -U postgres -v ON_ERROR_STOP=1 -At "$@"; }
pg_live() { docker exec -i aether-postgres psql -U postgres -v ON_ERROR_STOP=1 -At "$@"; }

# Postgres: the newest base backup, unpacked into a volume of its own and
# started without a network.
restore_postgres() {
  local name
  name=$(newest postgres '^[0-9]{8}T[0-9]{6}Z$')
  if [ -z "$name" ]; then fail "postgres: no base backup\${LIMIT:+ at or before $MOMENT}"; return 1; fi
  rclone copy "backup:$P/postgres/$name" "$WORK/base"
  docker volume create aether-drill-postgres > /dev/null
  docker run --rm --user 0 --entrypoint sh -v aether-drill-postgres:/data -v "$WORK/base:/base:ro" "$PG_IMAGE" \\
    -c 'tar -xzf /base/base.tar.gz -C /data && mkdir -p /data/pg_wal && tar -xzf /base/pg_wal.tar.gz -C /data/pg_wal && chown -R 999:999 /data && chmod 700 /data'
  docker run -d --name aether-drill-postgres --network none -v aether-drill-postgres:/var/lib/postgresql/data "$PG_IMAGE" > /dev/null
  for _ in $(seq 120); do
    if docker exec aether-drill-postgres pg_isready -U postgres -q 2> /dev/null; then
      BACKUP_TIME=$(iso "$name")
      pass "postgres: base backup $name restored"
      return 0
    fi
    sleep 5
  done
  fail "postgres: base backup $name didn't start in 10 minutes"
  docker logs --tail 20 aether-drill-postgres 2>&1 | while read -r line; do note "$line"; done
  return 1
}

bao_drill() { docker exec -i -e BAO_ADDR=http://127.0.0.1:8200 \${BAO_DRILL_TOKEN:+-e BAO_TOKEN="$BAO_DRILL_TOKEN"} aether-drill-openbao bao "$@"; }
openbao_up() {
  docker run -d --name aether-drill-openbao --network none -e BAO_LOCAL_CONFIG='${DRILL_OPENBAO_CONFIG}' "$BAO_IMAGE" server > /dev/null
}
openbao_copy() { chmod 644 "$1"; docker cp "$1" aether-drill-openbao:/tmp/openbao.snap > /dev/null; }
`;
}

function kubernetesParts(): string {
  return `need kubectl
NS="\${DRILL_NAMESPACE:-aether}"
LIVE=1
for kind in cluster/aether-drill pod/aether-drill-openbao; do
  if kubectl get -n "$NS" "$kind" > /dev/null 2>&1; then echo "drill: $kind is left from an earlier drill: kubectl delete -n $NS $kind" >&2; exit 2; fi
done

cleanup() {
  if [ "\${DRILL_KEEP:-}" = 1 ]; then
    echo "kept: cluster/aether-drill and pod/aether-drill-openbao in $NS, $WORK"
  else
    kubectl delete -n "$NS" cluster/aether-drill pod/aether-drill-openbao --ignore-not-found --wait=false > /dev/null 2>&1 || true
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

pg_drill() { kubectl exec -i -n "$NS" aether-drill-1 -c postgres -- psql -U postgres -v ON_ERROR_STOP=1 -At "$@"; }
pg_live() { kubectl exec -i -n "$NS" aether-postgres-1 -c postgres -- psql -U postgres -v ON_ERROR_STOP=1 -At "$@"; }

# Postgres: a second CloudNativePG cluster recovered from the live one's
# Barman backups (its base backups and WAL in the bucket), archiving nothing.
restore_postgres() {
  local store image target=""
  store=$(kubectl get cluster aether-postgres -n "$NS" -o jsonpath='{.spec.backup.barmanObjectStore}')
  image=$(kubectl get cluster aether-postgres -n "$NS" -o jsonpath='{.spec.imageName}')
  if [ -z "$store" ]; then fail "postgres: the cluster aether-postgres has no backups (aether:backup)"; return 1; fi
  if [ -n "$MOMENT" ]; then target="recoveryTarget: { targetTime: \\"$MOMENT\\" }"; fi
  kubectl apply -f - > /dev/null << EOF
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: aether-drill
  namespace: $NS
  labels: { app.kubernetes.io/part-of: aether-os, aether-os/drill: "true" }
spec:
  instances: 1
  imageName: $image
  storage: { size: \${DRILL_STORAGE:-20Gi} }
  bootstrap:
    recovery:
      source: aether-postgres
      $target
  externalClusters:
    - name: aether-postgres
      barmanObjectStore: $store
EOF
  if kubectl wait -n "$NS" cluster/aether-drill --for=condition=Ready --timeout="\${DRILL_TIMEOUT:-3600}s" > /dev/null; then
    BACKUP_TIME="\${MOMENT:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"
    pass "postgres: recovered to \${MOMENT:-the newest WAL}"
    return 0
  fi
  fail "postgres: the recovered cluster wasn't ready in \${DRILL_TIMEOUT:-3600} seconds"
  kubectl get -n "$NS" cluster/aether-drill -o jsonpath='{.status.phase}: {.status.phaseReason}' 2>&1 | while read -r line; do note "$line"; done
  return 1
}

bao_drill() { kubectl exec -i -n "$NS" aether-drill-openbao -- env BAO_ADDR=http://127.0.0.1:8200 \${BAO_DRILL_TOKEN:+BAO_TOKEN="$BAO_DRILL_TOKEN"} bao "$@"; }
openbao_up() {
  local image
  image=$(kubectl get statefulset openbao -n "$NS" -o jsonpath='{.spec.template.spec.containers[0].image}')
  kubectl apply -f - > /dev/null << EOF
apiVersion: v1
kind: Pod
metadata:
  name: aether-drill-openbao
  namespace: $NS
  labels: { app.kubernetes.io/part-of: aether-os, aether-os/drill: "true" }
spec:
  restartPolicy: Never
  securityContext: { runAsUser: 100, runAsNonRoot: true, fsGroup: 1000 }
  containers:
    - name: openbao
      image: $image
      args: [server]
      env: [{ name: BAO_LOCAL_CONFIG, value: '${DRILL_OPENBAO_CONFIG}' }]
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      volumeMounts: [{ name: data, mountPath: /openbao/file }, { name: tmp, mountPath: /tmp }]
  volumes: [{ name: data, emptyDir: {} }, { name: tmp, emptyDir: {} }]
EOF
  kubectl wait -n "$NS" pod/aether-drill-openbao --for=condition=Ready --timeout=300s > /dev/null
}
openbao_copy() { kubectl cp "$1" "$NS/aether-drill-openbao:/tmp/openbao.snap" > /dev/null; }
`;
}

function checks({ files, databases }: DrillScriptOptions): string {
  const loculus = files && databases.includes('loculus');
  return `
# Every database: there, with its migrations table; its tables' rows beside
# the live ones (what happened after the backup isn't in it, so fewer rows
# are expected; a table with less than half is worth a look).
counts() {
  echo "SELECT format('SELECT %L, count(*) FROM %I', table_name, table_name) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name \\\\gexec" |
    "$1" -d "$2" | LC_ALL=C sort -t '|' -k 1,1
}
check_databases() {
  local db last tables low
  for db in "\${DATABASES[@]}"; do
    if [ "$(pg_drill -d postgres -c "SELECT count(*) FROM pg_database WHERE datname = '$db'")" != 1 ]; then
      fail "postgres: the database $db is missing"
      continue
    fi
    if ! last=$(pg_drill -d "$db" -c 'SELECT name FROM migrations ORDER BY id DESC LIMIT 1' 2> /dev/null); then
      fail "postgres: $db has no migrations table"
      continue
    fi
    if ! counts pg_drill "$db" > "$WORK/$db.drill"; then
      fail "postgres: $db's tables couldn't be counted"
      continue
    fi
    tables=$(wc -l < "$WORK/$db.drill")
    pass "postgres: $db, $tables tables, its last migration \${last:-none}"
    if [ "$LIVE" = 1 ] && counts pg_live "$db" > "$WORK/$db.live" 2> /dev/null; then
      low=$(LC_ALL=C join -t '|' -a 2 -e 0 -o 0,1.2,2.2 "$WORK/$db.drill" "$WORK/$db.live" |
        awk -F '|' '$3 > 0 && $2 * 2 < $3 { printf "%s %s of %s; ", $1, $2, $3 }')
      if [ -n "$low" ]; then warn "postgres: $db has fewer rows than live in: $low"; fi
    fi
  done
}
${
  loculus
    ? `
# Loculus's files: a sample of those completed an hour before the backup (the
# copy runs hourly), read from the backup bucket as they were then.
check_files() {
  local key sum got n=0 bad=0
  pg_drill -d loculus -F ' ' -c "SELECT object_key, sha256 FROM files WHERE status = 'available' AND completed_at < timestamptz '$BACKUP_TIME' - interval '1 hour' ORDER BY random() LIMIT $SAMPLE" > "$WORK/files"
  while read -r key sum; do
    n=$((n + 1))
    got=$(rclone cat "backup:$P/files/$key" --s3-version-at "$BACKUP_TIME" 2> /dev/null | sha256sum | cut -d ' ' -f 1)
    if [ "$got" != "$sum" ]; then bad=$((bad + 1)); note "$key: expected $sum, read $got"; fi
  done < "$WORK/files"
  if [ "$n" = 0 ]; then warn "files: none to check"
  elif [ "$bad" = 0 ]; then pass "files: $n of Loculus's files match their SHA-256"
  else fail "files: $bad of $n of Loculus's files are missing or differ"; fi
}
`
    : ''
}
# OpenBao: a fresh one, initialized with a throwaway key, takes the newest
# snapshot; the snapshot's own keys (the original ones) unseal it after.
check_openbao() {
  local snap init key status
  snap=$(newest openbao '^openbao-[0-9]{8}T[0-9]{6}Z\\.snap$')
  if [ -z "$snap" ]; then fail "openbao: no snapshot\${LIMIT:+ at or before $MOMENT}"; return; fi
  rclone copyto "backup:$P/openbao/$snap" "$WORK/openbao.snap"
  openbao_up
  for _ in $(seq 60); do
    status=0
    bao_drill status > /dev/null 2>&1 || status=$?
    if [ "$status" = 2 ]; then break; fi
    sleep 2
  done
  init=$(bao_drill operator init -key-shares=1 -key-threshold=1)
  key=$(echo "$init" | awk '/^Unseal Key 1:/ { print $4 }')
  BAO_DRILL_TOKEN=$(echo "$init" | awk '/^Initial Root Token:/ { print $4 }')
  bao_drill operator unseal "$key" > /dev/null
  openbao_copy "$WORK/openbao.snap"
  if ! bao_drill operator raft snapshot restore -force /tmp/openbao.snap; then
    fail "openbao: the snapshot $snap didn't restore"
    return
  fi
  pass "openbao: snapshot $snap restored"
  BAO_DRILL_TOKEN=""
  if [ -z "\${DRILL_UNSEAL_KEYS:-}" ]; then
    warn "openbao: not unsealed with the original keys (DRILL_UNSEAL_KEYS not given)"
    return
  fi
  while read -r key; do
    if [ -n "$key" ]; then bao_drill operator unseal "$key" < /dev/null > /dev/null 2>&1 || true; fi
  done < "$DRILL_UNSEAL_KEYS"
  status=0
  bao_drill status > /dev/null 2>&1 || status=$?
  if [ "$status" = 0 ]; then pass "openbao: unsealed with the original keys"
  else fail "openbao: still sealed after the original keys"; fi
}

if restore_postgres; then
  check_databases${loculus ? '\n  check_files' : ''}
fi
check_openbao

ELAPSED=$(($(date +%s) - START_SECONDS))
echo "recovery time: $ELAPSED seconds (the data, without starting the services)" | tee -a "$REPORT"
if [ "$FAILED" = 0 ]; then echo "result: passed" >> "$REPORT"; else echo "result: failed" >> "$REPORT"; fi
rclone rcat "backup:$P/drills/$STARTED.txt" < "$REPORT" || echo "drill: couldn't write the report to backup:$P/drills/" >&2
exit "$FAILED"`;
}
