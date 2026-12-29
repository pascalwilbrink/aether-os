import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { drillScript } from './drill.js';

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * Stand-ins for rclone and docker: a bucket with two base backups and two
 * OpenBao snapshots, and a Postgres and OpenBao that answer what the drill
 * asks. Every call is logged.
 */
const RCLONE = `#!/usr/bin/env bash
echo "$*" >> "$STUB/rclone.log"
case "$1" in
  lsf)
    case "$2" in
      */postgres) printf '20261201T000000Z/\\n20261229T030000Z/\\n' ;;
      */openbao) printf 'openbao-20261229T020000Z.snap\\nopenbao-20261229T040000Z.snap\\n' ;;
    esac ;;
  copy) mkdir -p "$3"; touch "$3/base.tar.gz" "$3/pg_wal.tar.gz" ;;
  copyto) touch "$3" ;;
  cat) key="\${2##*/files/}"; printf 'bytes of %s' "$key" ;;
  rcat) cat > "$STUB/report.txt" ;;
esac
`;

const DOCKER = `#!/usr/bin/env bash
echo "$*" >> "$STUB/docker.log"
case "$1" in
  inspect)
    case "$*" in
      *'.State.Running'*aether-postgres) echo true ;;
      *'.Config.Image'*aether-postgres) echo pgvector/pgvector:live ;;
      *aether-drill-*) exit 1 ;;
      *) exit 1 ;;
    esac ;;
  exec)
    case "$*" in
      *pg_isready*) exit 0 ;;
      *"SELECT object_key"*) printf 'p/a %s\\np/b %s\\n' "$(printf 'bytes of p/a' | sha256sum | cut -d ' ' -f 1)" "$FILE_B_SHA" ;;
      *' status'*) if [ -f "$STUB/unsealed" ]; then exit 0; else exit 2; fi ;;
      *'operator init'*) printf 'Unseal Key 1: throwaway\\n\\nInitial Root Token: s.root\\n' ;;
      *'operator unseal original'*) touch "$STUB/unsealed" ;;
      *'operator unseal'*) ;;
      *'snapshot restore'*) exit 0 ;;
      *pg_database*) echo 1 ;;
      *migrations*) echo AddFiles1767000000000 ;;
      *aether-drill-postgres*psql*) cat > /dev/null; printf 'files|3\\nusers|10\\n' ;;
      *aether-postgres*psql*) cat > /dev/null; printf 'files|3\\nusers|100\\nwebhooks|4\\n' ;;
    esac ;;
esac
exit 0
`;

describe('drill.sh', () => {
  let stub: string;

  beforeEach(() => {
    stub = mkdtempSync(join(tmpdir(), 'faber-drill-'));
    for (const [name, text] of [
      ['rclone', RCLONE],
      ['docker', DOCKER],
    ]) {
      writeFileSync(join(stub, name), text);
      chmodSync(join(stub, name), 0o755);
    }
    writeFileSync(join(stub, 'drill.sh'), script());
    writeFileSync(join(stub, 'keys'), 'original\n');
  });
  afterEach(() => rmSync(stub, { recursive: true, force: true }));

  const script = () =>
    drillScript({
      target: 'docker',
      databases: ['loculus', 'polis'],
      files: true,
      images: { postgres: 'pgvector/pgvector:x', openbao: 'openbao/openbao:x' },
    });

  const run = (env: Record<string, string>) =>
    spawnSync('bash', [join(stub, 'drill.sh')], {
      encoding: 'utf8',
      env: {
        PATH: `${stub}:${process.env.PATH ?? ''}`,
        STUB: stub,
        BACKUP_PATH: 'aether-backups/prod/',
        DRILL_UNSEAL_KEYS: join(stub, 'keys'),
        FILE_B_SHA: sha('bytes of p/b'),
        ...env,
      },
    });

  it('restores the newest backups, checks them and writes the report to the bucket', () => {
    const result = run({});
    const report = readFileSync(join(stub, 'report.txt'), 'utf8');
    expect(result.status, result.stderr + result.stdout).toBe(0);
    expect(report).toContain(
      'PASS postgres: base backup 20261229T030000Z restored',
    );
    expect(report).toContain(
      'PASS postgres: polis, 2 tables, its last migration AddFiles1767000000000',
    );
    // Fewer rows than live, and a table the backup doesn't have yet.
    expect(report).toContain('users 10 of 100; webhooks 0 of 4;');
    expect(report).toContain(
      "PASS files: 2 of Loculus's files match their SHA-256",
    );
    expect(report).toContain(
      'PASS openbao: snapshot openbao-20261229T040000Z.snap restored',
    );
    expect(report).toContain('PASS openbao: unsealed with the original keys');
    expect(report).toMatch(/recovery time: \d+ seconds/);
    expect(report).toContain('result: passed');

    const rclone = readFileSync(join(stub, 'rclone.log'), 'utf8');
    expect(rclone).toContain(
      'cat backup:aether-backups/prod/files/p/a --s3-version-at 2026-12-29T03:00:00Z',
    );
    expect(rclone).toMatch(
      /rcat backup:aether-backups\/prod\/drills\/\d{8}T\d{6}Z\.txt/,
    );
    const docker = readFileSync(join(stub, 'docker.log'), 'utf8');
    // The live images, without a network; removed afterwards.
    expect(docker).toContain(
      'run -d --name aether-drill-postgres --network none -v aether-drill-postgres:/var/lib/postgresql/data pgvector/pgvector:live',
    );
    expect(docker).toContain('openbao/openbao:x server');
    expect(docker).toContain(
      'rm -f aether-drill-postgres aether-drill-openbao',
    );
    expect(docker).toContain('volume rm -f aether-drill-postgres');
  });

  it('takes the backups at or before the moment', () => {
    const result = run({ DRILL_MOMENT: '2026-12-29T03:30:00Z' });
    expect(result.status, result.stderr + result.stdout).toBe(0);
    const report = readFileSync(join(stub, 'report.txt'), 'utf8');
    expect(report).toContain('base backup 20261229T030000Z restored');
    expect(report).toContain('snapshot openbao-20261229T020000Z.snap restored');
  });

  it('fails on a file that differs, and on OpenBao left sealed', () => {
    const result = run({
      FILE_B_SHA: sha('other bytes'),
      DRILL_UNSEAL_KEYS: '',
    });
    expect(result.status).toBe(1);
    const report = readFileSync(join(stub, 'report.txt'), 'utf8');
    expect(report).toContain(
      "FAIL files: 1 of 2 of Loculus's files are missing or differ",
    );
    expect(report).toContain(
      `p/b: expected ${sha('other bytes')}, read ${sha('bytes of p/b')}`,
    );
    expect(report).toContain(
      'WARN openbao: not unsealed with the original keys',
    );
    expect(report).toContain('result: failed');
  });

  it('is valid shell on both targets', () => {
    for (const target of ['docker', 'kubernetes'] as const) {
      const file = join(stub, `${target}.sh`);
      writeFileSync(
        file,
        drillScript({
          target,
          databases: ['polis'],
          files: false,
          images: { postgres: 'p', openbao: 'o' },
        }),
      );
      const result = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
    }
  });
});
