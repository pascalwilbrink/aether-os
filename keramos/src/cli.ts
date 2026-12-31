#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { openBrowser } from './auth/browser.js';
import { KeyringTokenStore } from './auth/token-store.js';
import { run } from './program.js';

const { version } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as {
  version: string;
};

process.exitCode = await run(process.argv.slice(2), {
  io: {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
    interactive: Boolean(process.stdin.isTTY) && process.env.CI !== 'true',
  },
  env: process.env,
  cwd: process.cwd(),
  platform: process.platform,
  home: homedir(),
  version,
  tokenStore: new KeyringTokenStore(),
  openBrowser: (url) => openBrowser(url),
  loginTimeoutMs: 5 * 60_000,
});
