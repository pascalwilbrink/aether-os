import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryTokenStore, type TokenStore } from '../auth/token-store.js';
import { run } from '../program.js';

/** A run's result as a test sees it. */
export interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

/** A sandbox per test: its own home, configuration directory and working directory. */
export class Sandbox {
  readonly root = mkdtempSync(join(tmpdir(), 'keramos-'));
  readonly home = join(this.root, 'home');
  readonly configHome = join(this.root, 'config');
  readonly configFile = join(this.configHome, 'keramos', 'config.yaml');
  cwd = join(this.root, 'work');
  env: NodeJS.ProcessEnv;
  tokenStore: TokenStore = new MemoryTokenStore();
  openBrowser: (url: string) => Promise<boolean> = () => Promise.resolve(false);
  loginTimeoutMs = 2000;
  pollIntervalMs = 1;

  constructor(env: NodeJS.ProcessEnv = {}) {
    mkdirSync(this.home, { recursive: true });
    mkdirSync(this.cwd, { recursive: true });
    this.env = { XDG_CONFIG_HOME: this.configHome, ...env };
  }

  /** Writes a file under the sandbox's root (directories made as needed). */
  write(path: string, content: string): string {
    const full = join(this.root, path);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, content);
    return full;
  }

  async run(...argv: string[]): Promise<Ran> {
    let stdout = '';
    let stderr = '';
    const code = await run(argv, {
      io: {
        stdout: (text) => (stdout += text),
        stderr: (text) => (stderr += text),
        interactive: false,
      },
      env: this.env,
      cwd: this.cwd,
      platform: 'linux',
      home: this.home,
      version: '0.0.0-test',
      tokenStore: this.tokenStore,
      openBrowser: this.openBrowser,
      loginTimeoutMs: this.loginTimeoutMs,
      pollIntervalMs: this.pollIntervalMs,
    });
    return { code, stdout, stderr };
  }
}
