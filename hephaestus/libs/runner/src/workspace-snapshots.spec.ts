import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TaskResponse } from '@hephaestus/tasks';

import {
  FileStore,
  FileStoreError,
  type DescribedFile,
  type FetchedFile,
  type FileToStore,
  type StoredFile,
} from './file-store.js';
import { RunnerFailure } from './runner.errors.js';
import type { Sandbox } from './sandbox-provisioner.js';
import { WorkspaceSnapshots } from './workspace-snapshots.js';

/** A sandbox whose `/workspace` is a directory here: its scripts run for real. */
function localSandbox(root: string): Sandbox {
  return {
    reference: {},
    exec: (command, options) => {
      const [file, ...args] = command.map((arg) =>
        arg.replaceAll('/workspace', root),
      );
      const result = spawnSync(file, args, {
        input: options?.stdin,
        env: { PATH: process.env.PATH, HOME: root },
      });
      return Promise.resolve({
        exitCode: result.status ?? 1,
        stdout: result.stdout,
        stderr: result.stderr.toString(),
      });
    },
  };
}

/** Loculus as a map of files. */
class MemoryFiles extends FileStore {
  readonly available = true;
  readonly stored = new Map<string, FileToStore>();
  failure: FileStoreError | null = null;
  store(
    _task: TaskResponse,
    _token: string,
    file: FileToStore,
  ): Promise<StoredFile> {
    const fileId = `0193a1b2-c3d4-7e5f-8a9b-00000000000${this.stored.size}`;
    this.stored.set(fileId, file);
    return Promise.resolve({
      fileId,
      fileName: file.fileName,
      contentType: file.contentType,
      sizeBytes: file.bytes.length,
      sha256: createHash('sha256').update(file.bytes).digest('hex'),
    });
  }
  fetch(
    _task: TaskResponse,
    _token: string,
    fileId: string,
  ): Promise<FetchedFile> {
    if (this.failure) return Promise.reject(this.failure);
    const file = this.stored.get(fileId);
    if (!file) return Promise.reject(new FileStoreError('gone'));
    return Promise.resolve(file);
  }
  describe(): Promise<DescribedFile> {
    throw new Error('not used');
  }
  downloadUrl(): Promise<string> {
    throw new Error('not used');
  }
}

const TASK = { id: 't', organizationId: 'o', projectId: 'p' } as TaskResponse;

describe('WorkspaceSnapshots (docs/tasks.md, Sandboxes across long waits)', () => {
  let first: string;
  let second: string;
  beforeEach(() => {
    first = mkdtempSync(join(tmpdir(), 'aether-ws-'));
    second = mkdtempSync(join(tmpdir(), 'aether-ws-'));
  });
  afterEach(() => {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  });

  it('keeps the workspace without the repository, inputs and skills, and brings it back', async () => {
    mkdirSync(join(first, 'app/src'), { recursive: true });
    writeFileSync(join(first, 'app/src/index.ts'), 'export {};\n');
    writeFileSync(join(first, '.notes'), 'hidden\n');
    writeFileSync(join(first, '-dash'), 'odd name\n');
    for (const dropped of ['repo', 'inputs', 'skills']) {
      mkdirSync(join(first, dropped));
      writeFileSync(join(first, dropped, 'x'), dropped);
    }
    const files = new MemoryFiles();
    const snapshots = new WorkspaceSnapshots(files, 1024 * 1024);

    const outcome = await snapshots.keep(
      TASK,
      'token',
      localSandbox(first),
      'e-1',
    );
    expect(outcome.kept).toMatchObject({ sizeBytes: expect.any(Number) });
    expect([...files.stored.values()][0]).toMatchObject({
      fileName: 'workspace-e-1.tar.gz',
      contentType: 'application/gzip',
    });

    await snapshots.restore(TASK, 'token', localSandbox(second), outcome.kept!);
    expect(readFileSync(join(second, 'app/src/index.ts'), 'utf8')).toBe(
      'export {};\n',
    );
    expect(readFileSync(join(second, '.notes'), 'utf8')).toBe('hidden\n');
    expect(readFileSync(join(second, '-dash'), 'utf8')).toBe('odd name\n');
    for (const dropped of ['repo', 'inputs', 'skills']) {
      expect(existsSync(join(second, dropped))).toBe(false);
    }
  });

  it('keeps nothing when there is nothing but what comes back anyway', async () => {
    mkdirSync(join(first, 'repo'));
    const snapshots = new WorkspaceSnapshots(new MemoryFiles(), 1024);
    expect(
      await snapshots.keep(TASK, 'token', localSandbox(first), 'e-1'),
    ).toEqual({
      kept: null,
      notKept: null,
    });
  });

  it('says why it kept none: too large, turned off, no sandbox', async () => {
    writeFileSync(
      join(first, 'big'),
      Buffer.from(createHash('sha512').update('x').digest('hex').repeat(200)),
    );
    const tooLarge = await new WorkspaceSnapshots(new MemoryFiles(), 10).keep(
      TASK,
      'token',
      localSandbox(first),
      'e-1',
    );
    expect(tooLarge.kept).toBeNull();
    expect(tooLarge).toMatchObject({
      notKept: expect.stringContaining('WORKSPACE_SNAPSHOT_MAX_BYTES'),
    });
    expect(
      await new WorkspaceSnapshots(new MemoryFiles(), 0).keep(
        TASK,
        'token',
        localSandbox(first),
        'e-1',
      ),
    ).toMatchObject({
      kept: null,
      notKept: 'Keeping workspaces is turned off',
    });
    expect(
      await new WorkspaceSnapshots(new MemoryFiles(), 1024).keep(
        TASK,
        'token',
        null,
        'e-1',
      ),
    ).toEqual({ kept: null, notKept: null });
  });

  it('fails the execution when the kept file is gone or altered, and retries when Loculus is down', async () => {
    writeFileSync(join(first, 'notes.md'), 'hello\n');
    const files = new MemoryFiles();
    const snapshots = new WorkspaceSnapshots(files, 1024 * 1024);
    const { kept } = await snapshots.keep(
      TASK,
      'token',
      localSandbox(first),
      'e-1',
    );

    const altered = { ...kept!, sha256: 'b'.repeat(64) };
    await expect(
      snapshots.restore(TASK, 'token', localSandbox(second), altered),
    ).rejects.toMatchObject({
      name: 'RunnerFailure',
      retryable: false,
    });
    await expect(
      snapshots.restore(TASK, 'token', localSandbox(second), {
        ...kept!,
        fileId: 'gone',
      }),
    ).rejects.toBeInstanceOf(RunnerFailure);
    files.failure = new FileStoreError('Loculus is down', true);
    await expect(
      snapshots.restore(TASK, 'token', localSandbox(second), kept!),
    ).rejects.toMatchObject({
      retryable: true,
    });
  });
});
