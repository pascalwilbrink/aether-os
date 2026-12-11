#!/usr/bin/env node
// Fills every package's .env from the root .env (scripts/env/README.md):
//
//   pnpm env:sync                   # root .env → polis/.env, ui/iris/.env, …
//   pnpm env:sync --only polis,iris # those packages only (directory or prefix)
//   pnpm env:sync --force           # also replace .env files it didn't write (kept as .env.bak)
//   pnpm env:sync --check [file]    # write nothing: does the file (default .env.example) fill every package? (CI)
//
// Each package's variables come from its env.schema.json: `<PREFIX>__<NAME>`
// when the root sets it, else `<NAME>`. Nothing is written while anything is
// wrong.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import {
  HEADER,
  parseDotenv,
  renderPackageEnv,
  resolvePackage,
  unusedProblems,
} from './env-files.mjs';
import { findPackages, readSchema } from './packages.mjs';

const args = process.argv.slice(2);
const check = args.includes('--check');
const force = args.includes('--force');
const onlyArg = args.indexOf('--only');
const only = onlyArg >= 0 ? (args[onlyArg + 1] ?? '').split(',') : null;
const root = resolve(import.meta.dirname, '../..');

const checkFile = check ? args.find((arg) => !arg.startsWith('--')) : null;
const source = resolve(root, checkFile ?? (check ? '.env.example' : '.env'));
if (!existsSync(source)) {
  console.error(
    `${relative(root, source)} doesn't exist: copy .env.example to .env at the root first.`,
  );
  process.exit(1);
}
const parsed = parseDotenv(readFileSync(source, 'utf8'));
const problems = parsed.problems.map(
  (problem) => `${relative(root, source)}: ${problem}`,
);

const all = findPackages(root);
const packages = only
  ? all.filter(
      (pkg) =>
        only.includes(pkg.dir) ||
        only.includes(pkg.prefix.toLowerCase()) ||
        only.includes(pkg.prefix),
    )
  : all;
if (only && packages.length === 0) {
  console.error(`--only ${only.join(',')} names no package`);
  process.exit(1);
}
const schemas = all.map((pkg) => readSchema(root, pkg));
if (!only) problems.push(...unusedProblems(all, schemas, parsed.variables));

const outputs = [];
for (const pkg of packages) {
  const schema = schemas[all.indexOf(pkg)];
  const resolved = resolvePackage(pkg, schema, parsed.variables);
  problems.push(...resolved.problems.map((problem) => `${pkg.dir}: ${problem}`));
  outputs.push({ pkg, text: renderPackageEnv(pkg, resolved.values) });
}

if (problems.length > 0) {
  console.error(
    `${relative(root, source)} can't fill the packages' .env files:\n  ${problems.join('\n  ')}`,
  );
  process.exit(1);
}
if (check) {
  console.log(
    `${relative(root, source)} fills ${packages.length} packages' .env files.`,
  );
  process.exit(0);
}

let skipped = 0;
let unchanged = 0;
for (const { pkg, text } of outputs) {
  const path = join(root, pkg.dir, '.env');
  if (existsSync(path)) {
    const current = readFileSync(path, 'utf8');
    if (current === text) {
      unchanged++;
      continue;
    }
    if (!current.startsWith(HEADER)) {
      if (!force) {
        console.warn(
          `skipped ${pkg.dir}/.env: not written by env:sync (yours?); --force replaces it, keeping it as .env.bak`,
        );
        skipped++;
        continue;
      }
      copyFileSync(path, `${path}.bak`);
      console.log(`kept ${pkg.dir}/.env as ${pkg.dir}/.env.bak`);
    }
  }
  writeFileSync(path, text);
  console.log(`wrote ${pkg.dir}/.env`);
}
if (unchanged > 0) console.log(`${unchanged} .env file(s) already up to date`);
if (skipped > 0) process.exitCode = 1;
