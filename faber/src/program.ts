import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';

import { Command } from 'commander';

import { checkDescriptor } from './check.js';
import { unifiedDiff } from './diff.js';
import {
  type Descriptor,
  DESCRIPTOR_FILE,
  type MobileAppDescriptor,
  readDescriptor,
  readMobileApps,
  renderDescriptor,
} from './descriptor.js';
import { pistisClients } from './components/clients.js';
import { TARGETS, type TargetName } from './components/model.js';
import { readEnvironment, readKindEnvironment } from './environment.js';
import {
  DEPLOY_DIR,
  DEPLOY_SETTINGS,
  type GeneratedFile,
  platformProgram,
  platformVariables,
  readDeploySettings,
  renderDeploySettings,
  serviceProgram,
  TARGET_CHOICES,
} from './generate.js';
import { DOCKERFILE, renderDockerfile } from './image.js';
import { initDescriptor } from './init.js';
import { deploymentOrder } from './order.js';
import type { Prompts } from './prompts.js';
import {
  findPackage,
  readWorkspace,
  type Workspace,
  type WorkspacePackage,
} from './workspace.js';

/** A command ran and found problems (`faber check`), or was refused. */
export class FaberError extends Error {}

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
 * The described services a command names (every one when none is named);
 * naming one without a descriptor is an error.
 */
function select(
  workspace: Workspace,
  all: { pkg: WorkspacePackage; descriptor: Descriptor }[],
  services: string[],
): { pkg: WorkspacePackage; descriptor: Descriptor }[] {
  for (const service of services) {
    findPackage(workspace, service);
    if (!all.some((entry) => entry.pkg.name === service)) {
      throw new FaberError(
        `${service} has no ${DESCRIPTOR_FILE} (faber init ${service})`,
      );
    }
  }
  return services.length
    ? all.filter((entry) => services.includes(entry.pkg.name))
    : all;
}

/**
 * The image's problems: a `build.files` directory the service doesn't have,
 * and a Dockerfile that isn't what `faber image` writes.
 */
async function checkImage(
  service: string,
  dir: string,
  descriptor: Descriptor,
): Promise<string[]> {
  const errors: string[] = [];
  for (const path of Object.keys(descriptor.build?.files ?? {}).sort()) {
    if (!existsSync(join(dir, path))) {
      errors.push(`build.files: ${service} has no directory ${path}`);
    }
  }
  const dockerfile = await readText(join(dir, DOCKERFILE));
  if (descriptor.kind !== 'nest-service') {
    // Written by hand (Next.js's standalone output, Python with uv), so
    // only its presence.
    if (dockerfile === null) errors.push(`${DOCKERFILE} is missing`);
  } else if (dockerfile === null) {
    errors.push(`${DOCKERFILE} is missing (faber image ${service})`);
  } else if (dockerfile !== renderDockerfile(descriptor)) {
    errors.push(
      `${DOCKERFILE} isn't what faber image writes (faber image ${service}, and change the descriptor's build rather than the file)`,
    );
  }
  return errors;
}

/** `--target`'s value, checked; undefined when it's left out. */
function parseTarget(target: string | undefined): TargetName | undefined {
  if (target && !(TARGETS as readonly string[]).includes(target)) {
    throw new FaberError(`--target ${target}: one of ${TARGETS.join(', ')}`);
  }
  return target as TargetName | undefined;
}

/** A file's text, or null when there's none. */
async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

type Described = { pkg: WorkspacePackage; descriptor: Descriptor };

/** The platform variables each described service reads, from its build. */
async function platformUses(
  all: Described[],
): Promise<Record<string, ReturnType<typeof platformVariables>>> {
  const uses: Record<string, ReturnType<typeof platformVariables>> = {};
  for (const { pkg, descriptor } of all) {
    uses[descriptor.service] = platformVariables(
      await readKindEnvironment(descriptor.kind, pkg.name, pkg.dir),
    );
  }
  return uses;
}

/** The services that have a program under `deploy/services/`. */
async function generatedServices(root: string): Promise<string[]> {
  try {
    const entries = await readdir(join(root, DEPLOY_DIR, 'services'), {
      withFileTypes: true,
    });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

/** Everything `faber generate` writes for these services, on this target. */
async function deployFiles(
  target: TargetName,
  all: Described[],
  services: string[],
  apps: readonly MobileAppDescriptor[],
): Promise<GeneratedFile[]> {
  const uses = await platformUses(all);
  const files: GeneratedFile[] = [
    { path: DEPLOY_SETTINGS, text: renderDeploySettings({ target }) },
    ...platformProgram(
      target,
      all.map((e) => e.descriptor),
      uses,
    ),
  ];
  const clients = pistisClients(
    all.map((e) => e.descriptor),
    apps,
  );
  for (const { descriptor } of all) {
    if (services.includes(descriptor.service)) {
      files.push(
        ...serviceProgram(descriptor, uses[descriptor.service], clients),
      );
    }
  }
  return files;
}

/**
 * What's out of date under `deploy/`: with services named, their programs
 * (each reads only its own build); otherwise the platform's too, which
 * reads every service's, and programs left for a service without a
 * descriptor.
 */
async function checkDeploy(
  root: string,
  target: TargetName,
  all: Described[],
  named: string[] | null,
  apps: readonly MobileAppDescriptor[],
): Promise<string[]> {
  const generated = await generatedServices(root);
  const names = new Set(all.map((e) => e.descriptor.service));
  const stale: string[] = [];
  let expected: GeneratedFile[];
  if (named) {
    const selected = all.filter(
      (e) =>
        named.includes(e.descriptor.service) &&
        generated.includes(e.descriptor.service),
    );
    const uses = await platformUses(selected);
    const clients = pistisClients(
      all.map((e) => e.descriptor),
      apps,
    );
    expected = [
      { path: DEPLOY_SETTINGS, text: renderDeploySettings({ target }) },
      ...selected.flatMap(({ descriptor }) =>
        serviceProgram(descriptor, uses[descriptor.service], clients),
      ),
    ];
  } else {
    for (const service of generated) {
      if (!names.has(service)) {
        stale.push(
          `${DEPLOY_DIR}/services/${service} has no ${DESCRIPTOR_FILE} any more (remove it)`,
        );
      }
    }
    expected = await deployFiles(
      target,
      all,
      generated.filter((s) => names.has(s)),
      apps,
    );
  }
  for (const file of expected) {
    const path = join(root, DEPLOY_DIR, file.path);
    if ((await readText(path)) !== file.text) {
      stale.push(`${relative(root, path)} is out of date (faber generate)`);
    }
  }
  return stale;
}

/**
 * Faber's command line (commander; questions through inquirer, `Prompts`).
 * `init`, `check`, `list` and `image` work on the descriptors, `generate`
 * writes `deploy/` and `diff` shows what it would change.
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
            `${name} is a ${pkg.kind}: faber init writes descriptors for NestJS services only; write an app's by hand (ui/iris/faber.yaml is one)`,
          );
        }
        // The route's question answered by the options, when given.
        const route = flags.internal ? '' : flags.host;
        const answers: Prompts =
          route === undefined
            ? prompts
            : {
                ...prompts,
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
    .description(
      'Write deploy/platform/ and deploy/services/<service>/ for each service (the ones generated before when none is named)',
    )
    .argument('[services...]', 'the services (every described one with --all)')
    .option('--all', 'every described service')
    .option(
      '--target <target>',
      `where it deploys: ${TARGETS.join(' or ')} (asked for the first time when left out, then kept in deploy/settings.yaml)`,
    )
    .action(
      async (services: string[], flags: { all?: boolean; target?: string }) => {
        const workspace = await readWorkspace(cwd);
        const all = await described(workspace);
        const target =
          parseTarget(flags.target) ??
          (await readDeploySettings(workspace.root))?.target ??
          (await prompts.select(
            'Deploy Aether-os with plain Docker or on Kubernetes?',
            TARGET_CHOICES,
          ));
        const names = flags.all
          ? all.map((e) => e.descriptor.service)
          : services.length
            ? select(workspace, all, services).map((e) => e.descriptor.service)
            : await generatedServices(workspace.root);
        const apps = await readMobileApps(workspace.root);
        for (const file of await deployFiles(target, all, names, apps)) {
          const path = join(workspace.root, DEPLOY_DIR, file.path);
          const shown = relative(workspace.root, path);
          if ((await readText(path)) === file.text) {
            print(`${shown} is current`);
          } else {
            await mkdir(dirname(path), { recursive: true });
            await writeFile(path, file.text);
            print(`Wrote ${shown}`);
          }
        }
      },
    );

  program
    .command('image')
    .description(
      "Write each service's Dockerfile from the template (every one when none is named)",
    )
    .argument('[services...]')
    .action(async (services: string[]) => {
      const workspace = await readWorkspace(cwd);
      const selected = select(workspace, await described(workspace), services);
      for (const { pkg, descriptor } of selected) {
        const file = join(pkg.dir, DOCKERFILE);
        const path = relative(workspace.root, file);
        if (descriptor.kind !== 'nest-service') {
          print(`${path} is an app's, written by hand`);
          continue;
        }
        const text = renderDockerfile(descriptor);
        if ((await readText(file)) === text) {
          print(`${path} is current`);
        } else {
          await writeFile(file, text);
          print(`Wrote ${path}`);
        }
      }
    });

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
      const selected = select(workspace, all, services);
      let failed = 0;
      let deployFailed = false;
      for (const { pkg, descriptor } of selected) {
        const environment = await readKindEnvironment(
          descriptor.kind,
          pkg.name,
          pkg.dir,
        );
        const result = checkDescriptor(
          pkg.name,
          descriptor,
          environment,
          names,
        );
        if (descriptor.kind !== pkg.kind) {
          result.errors.push(
            `kind is ${descriptor.kind}, but ${pkg.name} is a ${pkg.kind} (its dependencies)`,
          );
        }
        result.errors.push(
          ...(await checkImage(pkg.name, pkg.dir, descriptor)),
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
      // Mobile apps (apps/<app>/faber.yaml): only their Pistis clients,
      // checked when every descriptor is.
      const apps = await readMobileApps(workspace.root);
      if (!services.length) {
        for (const app of apps) {
          const errors: string[] = [];
          try {
            pistisClients(
              all.map((e) => e.descriptor),
              [app],
            );
          } catch (error) {
            errors.push((error as Error).message);
          }
          print(`${errors.length ? '✗' : '✓'} ${app.service} (mobile app)`);
          for (const error of errors) print(`    error: ${error}`);
          if (errors.length) failed++;
        }
      }
      const settings = await readDeploySettings(workspace.root);
      if (settings) {
        const stale = await checkDeploy(
          workspace.root,
          settings.target,
          all,
          services.length ? services : null,
          apps,
        );
        print(
          `${stale.length ? '✗' : '✓'} ${DEPLOY_DIR}/ (${settings.target})`,
        );
        for (const error of stale) print(`    error: ${error}`);
        if (stale.length) deployFailed = true;
      }
      if (deployFailed && !failed) {
        throw new FaberError(`faber check: ${DEPLOY_DIR}/ is out of date`);
      }
      if (failed) {
        const checked = selected.length + (services.length ? 0 : apps.length);
        throw new FaberError(
          `faber check: ${failed} of ${checked} ${checked === 1 ? 'service' : 'services'} failed`,
        );
      }
    });

  program
    .command('diff')
    .description(
      'Show what generate would change under deploy/, without writing (the services generated before when none is named)',
    )
    .argument('[services...]', 'the services (every described one with --all)')
    .option('--all', 'every described service')
    .option(
      '--target <target>',
      `where it deploys: ${TARGETS.join(' or ')} (deploy/settings.yaml's when left out)`,
    )
    .action(
      async (services: string[], flags: { all?: boolean; target?: string }) => {
        const workspace = await readWorkspace(cwd);
        const all = await described(workspace);
        const target =
          parseTarget(flags.target) ??
          (await readDeploySettings(workspace.root))?.target;
        if (!target) {
          throw new FaberError(
            `faber diff: no ${DEPLOY_DIR}/${DEPLOY_SETTINGS} yet: pass --target, or run faber generate first`,
          );
        }
        const generated = await generatedServices(workspace.root);
        const names = flags.all
          ? all.map((e) => e.descriptor.service)
          : services.length
            ? select(workspace, all, services).map((e) => e.descriptor.service)
            : generated;
        let changed = 0;
        const apps = await readMobileApps(workspace.root);
        for (const file of await deployFiles(target, all, names, apps)) {
          const path = join(workspace.root, DEPLOY_DIR, file.path);
          const lines = unifiedDiff(
            relative(workspace.root, path),
            await readText(path),
            file.text,
          );
          if (lines.length) changed++;
          for (const line of lines) print(line);
        }
        const describedNames = new Set(all.map((e) => e.descriptor.service));
        const left =
          flags.all || !services.length
            ? generated.filter((s) => !describedNames.has(s))
            : [];
        for (const service of left) {
          print(
            `${DEPLOY_DIR}/services/${service} has no ${DESCRIPTOR_FILE} any more: generate leaves it, remove it`,
          );
        }
        if (!changed && !left.length)
          print(`No changes under ${DEPLOY_DIR}/ (${target})`);
      },
    );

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
        ...(await readMobileApps(workspace.root)).map((app) => [
          app.service,
          app.kind,
          '-',
          '-',
          `(App Links on ${app.appLinks})`,
          '-',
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
