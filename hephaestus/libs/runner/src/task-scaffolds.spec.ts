import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { zipSync } from 'fflate';

import type { ApiTypes } from '@hephaestus/core';
import type { TaskResponse } from '@hephaestus/tasks';

import {
  FileStore,
  FileStoreError,
  type DescribedFile,
  type FetchedFile,
  type StoredFile,
} from './file-store.js';
import type { Checkout } from './repository-checkouts.js';
import type { Sandbox } from './sandbox-provisioner.js';
import {
  planWrites,
  scaffoldDirectory,
  ScaffoldRenderer,
  TaskScaffolds,
  type RenderedScaffold,
} from './task-scaffolds.js';
import { withStartingPoint } from './mastra-agent-runtime.js';

const VERSION_ID = '0193a1b2-c3d4-7e5f-8a9b-0000000000f1';
const SCAFFOLD: ApiTypes.TaskScaffold = {
  templateVersionId: VERSION_ID,
  kind: 'template',
  name: 'laravel-feature',
  version: '1.2.0',
  parameters: { name: 'Invoice' },
  path: null,
  inputsSha256: 'a'.repeat(64),
};

/** A sandbox whose `/workspace` is a directory here: commands run for real. */
function localSandbox(root: string): Sandbox {
  const map = (arg: string) =>
    arg === '/workspace' || arg.startsWith('/workspace/')
      ? root + arg.slice('/workspace'.length)
      : arg;
  return {
    reference: {},
    exec: (command, options) => {
      const [file, ...args] = command.map(map);
      const result = spawnSync(file, args, {
        input: options?.stdin,
        env: {
          PATH: process.env.PATH,
          HOME: root,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_AUTHOR_NAME: 'Aether-os',
          GIT_AUTHOR_EMAIL: 'aether-os@example.com',
          GIT_COMMITTER_NAME: 'Aether-os',
          GIT_COMMITTER_EMAIL: 'aether-os@example.com',
        },
      });
      return Promise.resolve({
        exitCode: result.status ?? 1,
        stdout: result.stdout,
        stderr: result.stderr.toString(),
      });
    },
  };
}

class OneFile extends FileStore {
  readonly available = true;
  bytes = Buffer.alloc(0);
  failure: FileStoreError | null = null;
  store(): Promise<StoredFile> {
    throw new Error('not used');
  }
  fetch(): Promise<FetchedFile> {
    if (this.failure) return Promise.reject(this.failure);
    return Promise.resolve({
      fileName: 'scaffold.zip',
      contentType: 'application/zip',
      bytes: this.bytes,
    });
  }
  describe(): Promise<DescribedFile> {
    throw new Error('not used');
  }
  downloadUrl(): Promise<string> {
    throw new Error('not used');
  }
}

class Rendered extends ScaffoldRenderer {
  constructor(
    private readonly store: OneFile,
    private readonly files: Record<string, string>,
    private readonly conflicts: Record<
      string,
      'refuse' | 'skip' | 'replace'
    > = {},
  ) {
    super();
  }
  calls = 0;
  render(): Promise<RenderedScaffold> {
    this.calls += 1;
    this.store.bytes = Buffer.from(
      zipSync(
        Object.fromEntries(
          Object.entries(this.files).map(([path, text]) => [
            path,
            Buffer.from(text),
          ]),
        ),
      ),
    );
    return Promise.resolve({
      fileId: '0193a1b2-c3d4-7e5f-8a9b-0000000000e1',
      sha256: 'b'.repeat(64),
      files: Object.keys(this.files).map((path) => ({
        path,
        conflicts: this.conflicts[path] ?? 'refuse',
      })),
    });
  }
}

const FILES = {
  'app/Http/Controllers/InvoiceController.php': '<?php // controller',
  'app/Services/InvoiceService.php': '<?php // service',
};

describe('TaskScaffolds', () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'scaffold-'));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const task = (scaffold: ApiTypes.TaskScaffold | null = SCAFFOLD) =>
    ({ id: 'task-1', scaffold }) as unknown as TaskResponse;

  const git = (...args: string[]) =>
    spawnSync('git', ['-C', join(root, 'repo'), ...args], {
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: root },
    })
      .stdout.toString()
      .trim();

  function repository(): Checkout {
    mkdirSync(join(root, 'repo'));
    git('init', '-q', '-b', 'aether/task-1');
    git('config', 'user.name', 'Aether-os');
    git('config', 'user.email', 'aether-os@example.com');
    writeFileSync(join(root, 'repo', 'README.md'), '# App\n');
    writeFileSync(join(root, 'repo', '.gitignore'), 'storage/\n');
    git('add', '.');
    git('commit', '-q', '-m', 'Initial');
    return { path: '/workspace/repo', replay: false } as Checkout;
  }

  it('writes files where they go without a repository', async () => {
    const store = new OneFile();
    const scaffolds = new TaskScaffolds(new Rendered(store, FILES), store, 1e6);
    const written = await scaffolds.apply(
      task(),
      'token',
      localSandbox(root),
      null,
    );
    expect(written).toEqual({
      directory: '/workspace/app',
      fileId: expect.any(String),
      sha256: 'b'.repeat(64),
      written: Object.keys(FILES),
      skipped: [],
      replaced: [],
      commitSha: null,
      alreadyApplied: false,
    });
    expect(
      readFileSync(join(root, 'app/app/Services/InvoiceService.php'), 'utf8'),
    ).toBe('<?php // service');
  });

  it('commits them in a repository, once', async () => {
    const checkout = repository();
    const store = new OneFile();
    const renderer = new Rendered(store, {
      ...FILES,
      'storage/cache.txt': 'ignored',
    });
    const scaffolds = new TaskScaffolds(renderer, store, 1e6);
    const written = await scaffolds.apply(
      task(),
      'token',
      localSandbox(root),
      checkout,
    );
    expect(written?.directory).toBe('/workspace/repo');
    expect(written?.commitSha).toBe(git('rev-parse', 'HEAD'));
    const message = git('log', '-1', '--format=%B');
    expect(message).toContain('Scaffold laravel-feature@1.2.0');
    expect(message).toContain(`Aether-Scaffold: ${VERSION_ID}`);
    expect(message).toContain('Aether-Task: task-1');
    // The repository's .gitignore applies.
    expect(git('show', '--name-only', '--format=', 'HEAD').split('\n')).toEqual(
      Object.keys(FILES),
    );
    expect(existsSync(join(root, 'repo/storage/cache.txt'))).toBe(true);

    // Run again on the branch: left as it is, not rendered.
    const again = await scaffolds.apply(
      task(),
      'token',
      localSandbox(root),
      checkout,
    );
    expect(again).toMatchObject({
      alreadyApplied: true,
      commitSha: written?.commitSha,
      written: [],
    });
    expect(renderer.calls).toBe(1);
  });

  it('follows each file’s conflict mode', async () => {
    const checkout = repository();
    const store = new OneFile();
    const files = { 'README.md': '# Replaced\n', 'new.txt': 'new' };
    const refusing = new TaskScaffolds(new Rendered(store, files), store, 1e6);
    await expect(
      refusing.apply(task(), 'token', localSandbox(root), checkout),
    ).rejects.toMatchObject({
      reason: 'scaffold_failed',
      message: expect.stringContaining('README.md'),
    });
    // Nothing written before refusing.
    expect(existsSync(join(root, 'repo/new.txt'))).toBe(false);

    const skipping = new TaskScaffolds(
      new Rendered(store, files, { 'README.md': 'skip' }),
      store,
      1e6,
    );
    const skipped = await skipping.apply(
      task(),
      'token',
      localSandbox(root),
      checkout,
    );
    expect(skipped).toMatchObject({
      written: ['new.txt'],
      skipped: ['README.md'],
    });
    expect(readFileSync(join(root, 'repo/README.md'), 'utf8')).toBe('# App\n');
  });

  it('replaces files whose mode says so', async () => {
    const checkout = repository();
    const store = new OneFile();
    const scaffolds = new TaskScaffolds(
      new Rendered(
        store,
        { 'README.md': '# Replaced\n' },
        { 'README.md': 'replace' },
      ),
      store,
      1e6,
    );
    const replaced = await scaffolds.apply(
      task({ ...SCAFFOLD, path: 'docs' }),
      'token',
      localSandbox(root),
      checkout,
    );
    // Under its path, in the repository: README.md there is new.
    expect(replaced).toMatchObject({
      directory: '/workspace/repo/docs',
      written: ['README.md'],
    });
    expect(git('show', '--name-only', '--format=', 'HEAD')).toBe(
      'docs/README.md',
    );
  });

  it('fails as it should', async () => {
    const store = new OneFile();
    const scaffolds = new TaskScaffolds(new Rendered(store, FILES), store, 1e6);
    // No sandbox to write into.
    await expect(
      scaffolds.apply(task(), 'token', { reference: {} }, null),
    ).rejects.toMatchObject({ reason: 'infrastructure', retryable: false });
    // Loculus not answering is retried.
    store.failure = new FileStoreError('Loculus is down', true);
    await expect(
      scaffolds.apply(task(), 'token', localSandbox(root), null),
    ).rejects.toMatchObject({ reason: 'infrastructure', retryable: true });
    // No scaffold: nothing.
    await expect(
      scaffolds.apply(task(null), 'token', localSandbox(root), null),
    ).resolves.toBeNull();
  });
});

describe('scaffoldDirectory and planWrites', () => {
  it('put files where they go', () => {
    expect(scaffoldDirectory(null, true)).toBe('/workspace/repo');
    expect(scaffoldDirectory('web', true)).toBe('/workspace/repo/web');
    expect(scaffoldDirectory(null, false)).toBe('/workspace/app');
    expect(scaffoldDirectory('deck', false)).toBe('/workspace/deck');
  });

  it('decide per file', () => {
    expect(
      planWrites(
        [
          { path: 'a', conflicts: 'refuse' },
          { path: 'b', conflicts: 'skip' },
          { path: 'c', conflicts: 'replace' },
          { path: 'd', conflicts: 'refuse' },
        ],
        new Set(['b', 'c', 'd']),
      ),
    ).toEqual({ write: ['a'], skip: ['b'], replace: ['c'], refused: ['d'] });
  });
});

describe('withStartingPoint', () => {
  it('tells the agent what was scaffolded, to build on', () => {
    const prompt = withStartingPoint('Brief.', SCAFFOLD, {
      directory: '/workspace/repo',
      fileId: null,
      sha256: null,
      written: ['app/Services/InvoiceService.php'],
      skipped: ['README.md'],
      replaced: [],
      commitSha: 'abcdef1234567890',
      alreadyApplied: false,
    });
    expect(prompt).toContain('## Starting point');
    expect(prompt).toContain('the template laravel-feature@1.2.0');
    expect(prompt).toContain('"name": "Invoice"');
    expect(prompt).toContain('- app/Services/InvoiceService.php');
    expect(prompt).toContain('Left as they were (they existed):\n- README.md');
    expect(prompt).toContain('abcdef123456');
    expect(withStartingPoint('Brief.', null, null)).toBe('Brief.');
  });
});
