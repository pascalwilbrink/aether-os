import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { Command } from 'commander';

import { checkDescriptor } from './check.js';
import {
  type Descriptor,
  DESCRIPTOR_FILE,
  readDescriptor,
  renderDescriptor,
} from './descriptor.js';
import { readEnvironment } from './environment.js';
import { initDescriptor } from './init.js';
import { deploymentOrder } from './order.js';
import type { Prompts } from './prompts.js';
import {
  findPackage,
  readWorkspace,
  type Workspace,
  type WorkspacePackage,
} from './workspace.js';

/** A command that's declared but not built yet (CLAUDE.md, Roadmap). */
export class NotImplementedError extends Error {
  constructor(command: string) {
    super(`faber ${command}: not implemented yet (faber/CLAUDE.md, Roadmap)`);
  }
}

/** A command ran and found problems (`faber check`), or was refused. */
export class FaberError extends Error {}

const notImplemented = (command: string) => (): never => {
  throw new NotImplementedError(command);
};

export interface ProgramOptions {
  /** Where the workspace is looked for (the nearest `pnpm-workspace.yaml` up). */
  cwd?: string;
  /** Where results are printed, a line at a time. */
  print?: (line: string) => void;
}

/** The workspace's packages with a descriptor, in name order. */
async function described(
  workspace: Workspace,
): Promise<{ pkg: WorkspacePackage; descriptor: Descriptor }[]> {
  const found: { pkg: WorkspacePackage; descriptor: Descriptor }[] = [];
  for (const pkg of workspace.packages) {
    const descriptor = await readDescriptor(pkg.dir);
    if (descriptor) {
      found.push({ pkg, descriptor });
    }
  }
  return found.sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
}

/**
 * Faber's command line (commander; questions through inquirer, `Prompts`).
 * `init`, `check` and `list` work on the descriptors; `generate`, `image`
 * and `diff` are declared and come with the roadmap's next steps.
 */
export function createProgram(
  prompts: Prompts,
  options: ProgramOptions = {},
): Command {
  const cwd = options.cwd ?? process.cwd();
  const print = options.print ?? ((line: string) => console.log(line));

  const program = new Command('faber')
    .description(
      'Generates Pulumi TypeScript programs that deploy Aether-os services',
    )
    .version('0.0.1');

  program
    .command('init')
    .description('Write <service>/faber.yaml from the repository')
    .argument('[service]', 'the service (asked for when left out)')
    .option(
      '--host <host>',
      'its public host under the stack’s domain (asked for when left out; none for an internal service)',
    )
    .option('--internal', 'no public route (asks nothing about one)')
    .action(
      async (
        service: string | undefined,
        flags: { host?: string; internal?: boolean },
      ) => {
        const name = service ?? (await prompts.text('Which service?'));
        const workspace = await readWorkspace(cwd);
        const pkg = findPackage(workspace, name);
        const file = join(pkg.dir, DESCRIPTOR_FILE);
        if (existsSync(file)) {
          throw new FaberError(
            `${relative(workspace.root, file)} exists already; edit it instead`,
          );
        }
        if (pkg.kind !== 'nest-service') {
          throw new FaberError(
            `${name} is a ${pkg.kind}: faber init writes descriptors for NestJS services only, for now (faber/CLAUDE.md, Roadmap)`,
          );
        }
        // The route's question answered by the options, when given.
        const route = flags.internal ? '' : flags.host;
        const answers: Prompts =
          route === undefined
            ? prompts
            : {
                text: (message, defaultValue) =>
                  message.includes('public host')
                    ? Promise.resolve(route)
                    : prompts.text(message, defaultValue),
              };
        const environment = await readEnvironment(name, pkg.dir);
        const { descriptor, notes } = await initDescriptor(
          workspace,
          pkg,
          environment,
          answers,
        );
        await writeFile(file, renderDescriptor(descriptor, notes));
        print(
          `Wrote ${relative(workspace.root, file)}: review it, then faber check ${name}`,
        );
      },
    );

  program
    .command('generate')
    .description('Write deploy/services/<service>/ for each service')
    .argument('[services...]', 'the services (all with --all)')
    .option('--all', 'every service, and deploy/platform/')
    .action(notImplemented('generate'));

  program
    .command('image')
    .description("Write each service's Dockerfile from the template")
    .argument('[services...]')
    .action(notImplemented('image'));

  program
    .command('check')
    .description(
      'Validate the descriptors against their services (every one when none is named)',
    )
    .argument('[services...]')
    .action(async (services: string[]) => {
      const workspace = await readWorkspace(cwd);
      const all = await described(workspace);
      const names = new Set(all.map((entry) => entry.descriptor.service));
      for (const service of services) {
        findPackage(workspace, service);
        if (!all.some((entry) => entry.pkg.name === service)) {
          throw new FaberError(
            `${service} has no ${DESCRIPTOR_FILE} (faber init ${service})`,
          );
        }
      }
      const selected = services.length
        ? all.filter((entry) => services.includes(entry.pkg.name))
        : all;
      let failed = 0;
      for (const { pkg, descriptor } of selected) {
        const environment = await readEnvironment(pkg.name, pkg.dir);
        const result = checkDescriptor(
          pkg.name,
          descriptor,
          environment,
          names,
        );
        print(`${result.errors.length ? '✗' : '✓'} ${result.service}`);
        for (const error of result.errors) print(`    error: ${error}`);
        for (const warning of result.warnings) print(`    warning: ${warning}`);
        if (result.errors.length) failed++;
      }
      if (!selected.length) {
        print(
          `No ${DESCRIPTOR_FILE} in the workspace yet (faber init <service>)`,
        );
      }
      if (failed) {
        throw new FaberError(
          `faber check: ${failed} of ${selected.length} ${selected.length === 1 ? 'service' : 'services'} failed`,
        );
      }
    });

  program
    .command('diff')
    .description('Show what generate would change, without writing')
    .argument('[services...]')
    .action(notImplemented('diff'));

  program
    .command('list')
    .description('List the services with a descriptor')
    .option('--order', 'only their names, in deployment order')
    .action(async (flags: { order?: boolean }) => {
      const workspace = await readWorkspace(cwd);
      const all = await described(workspace);
      if (flags.order) {
        for (const service of deploymentOrder(all.map((e) => e.descriptor))) {
          print(service);
        }
        return;
      }
      const rows = [
        ['SERVICE', 'KIND', 'PORT', 'DATABASE', 'ROUTE', 'CALLS'],
        ...all.map(({ descriptor }) => [
          descriptor.service,
          descriptor.kind,
          String(descriptor.port),
          descriptor.database ?? '-',
          descriptor.route
            ? `${descriptor.route.host}${descriptor.route.path}`
            : '-',
          descriptor.calls.join(',') || '-',
        ]),
      ];
      const widths = rows[0].map((_, column) =>
        Math.max(...rows.map((row) => row[column].length)),
      );
      for (const row of rows) {
        print(
          row
            .map((cell, column) => cell.padEnd(widths[column]))
            .join('  ')
            .trimEnd(),
        );
      }
    });

  return program;
}
