import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';

import { apsDecisionProblem } from './aps-decision.js';
import { moduleProblems } from './module-rules.js';
import {
  INTERCEPTION_POINTS,
  isTestModule,
  RegoToolchain,
  type BundleContents,
  type PolicyProblem,
  type RegoSource,
} from './rego-toolchain.js';
import { SAMPLE_CONTEXTS } from './sample-contexts.js';

export const OPA_CLI_OPTIONS = Symbol('OPA_CLI_OPTIONS');

export interface OpaCliOptions {
  /** The `opa` binary. */
  opaPath: string;
  /** Per command; past it the command is stopped (and the check fails). */
  timeoutMs: number;
  /** The base policies' directory (`findBasePolicies()`). */
  basePolicies: string;
}

/**
 * Builtins a policy set may not call: they reach the network or OPA's own
 * configuration (which holds its credentials). The rest of OPA's builtins
 * are allowed; `opa check --capabilities` refuses these.
 */
const FORBIDDEN_BUILTINS = new Set([
  'http.send',
  'net.lookup_ip_addr',
  'opa.runtime',
]);

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

interface OpaError {
  message?: string;
  location?: { file?: string; row?: number };
}

/**
 * `RegoToolchain` with the `opa` binary, each call in a directory of its
 * own (removed afterwards). Versions are written as files and never
 * evaluated in Themis's own process.
 */
export class OpaCli extends RegoToolchain {
  private capabilities?: Promise<string>;

  constructor(private readonly options: OpaCliOptions) {
    super();
  }

  async check(
    modules: readonly RegoSource[],
    params: Record<string, unknown>,
  ): Promise<PolicyProblem[]> {
    return this.inDirectory('themis-check-', async (directory) => {
      const modulesDir = join(directory, 'modules');
      const dataDir = join(directory, 'data');
      const capabilities = join(directory, 'capabilities.json');
      await this.writeModules(modulesDir, modules);
      await writeJson(join(dataDir, 'policy', 'params', 'data.json'), params);
      await writeFile(capabilities, await this.restrictedCapabilities());
      const relativeTo = (file: string) => this.modulePath(file, modulesDir);

      // Themis's own rules, on each module's AST.
      const problems: PolicyProblem[] = [];
      for (const module of modules) {
        const parsed = await this.opa(
          ['parse', '--format', 'json', join(modulesDir, module.path)],
          directory,
        );
        if (parsed.code !== 0) {
          problems.push(...opaProblems('compile', parsed, relativeTo));
          continue;
        }
        problems.push(
          ...moduleProblems(module.path, JSON.parse(parsed.stdout) as unknown),
        );
      }
      if (problems.length > 0) {
        return problems;
      }

      // Compiled with the base policies, strictly, without forbidden builtins.
      const checked = await this.opa(
        [
          'check',
          '--strict',
          '--format',
          'json',
          '--capabilities',
          capabilities,
          this.options.basePolicies,
          modulesDir,
        ],
        directory,
      );
      if (checked.code !== 0) {
        return opaProblems('compile', checked, relativeTo);
      }

      // Its tests.
      if (modules.some((module) => isTestModule(module.path))) {
        const tested = await this.opa(
          [
            'test',
            '--format',
            'json',
            '--capabilities',
            capabilities,
            modulesDir,
            dataDir,
          ],
          directory,
        );
        const failures = testProblems(tested, relativeTo);
        if (failures.length > 0) {
          return failures;
        }
      }

      // Each point once, against a context like Hephaestus's.
      for (const point of INTERCEPTION_POINTS) {
        const input = join(directory, `${point}.json`);
        await writeJson(input, SAMPLE_CONTEXTS[point]);
        const evaluated = await this.opa(
          [
            'eval',
            '--format',
            'json',
            '--capabilities',
            capabilities,
            '--data',
            modulesDir,
            '--data',
            dataDir,
            '--input',
            input,
            `data.policy.${point}.decision`,
          ],
          directory,
        );
        if (evaluated.code !== 0) {
          problems.push(
            ...opaProblems('evaluate', evaluated, relativeTo).map(
              (problem) => ({
                ...problem,
                message: `${point}: ${problem.message}`,
              }),
            ),
          );
          continue;
        }
        const result = (
          JSON.parse(evaluated.stdout) as {
            result?: { expressions?: { value?: unknown }[] }[];
          }
        ).result;
        if (!result || result.length === 0) {
          continue; // No opinion on this point.
        }
        const invalid = apsDecisionProblem(
          result[0].expressions?.[0]?.value,
          point,
        );
        if (invalid) {
          problems.push({
            stage: 'evaluate',
            message: `data.policy.${point}.decision isn't an APS decision: ${invalid}.`,
            path: null,
            row: null,
          });
        }
      }
      return problems;
    });
  }

  async build(contents: BundleContents): Promise<Buffer> {
    return this.inDirectory('themis-bundle-', async (directory) => {
      const root = join(directory, 'bundle');
      await cp(this.options.basePolicies, root, {
        recursive: true,
        filter: (source) => !isTestModule(source),
      });
      for (const version of contents.versions) {
        const versionDir = join(root, 'aether', 'sets', version.key);
        const modulesDir = join(versionDir, 'modules');
        await this.writeModules(
          modulesDir,
          version.modules.filter((module) => !isTestModule(module.path)),
        );
        // `package policy…` and `data.policy…` become the version's own
        // namespace, `data.aether.sets.<key>…`.
        await this.mustSucceed(
          [
            'refactor',
            'move',
            '--path',
            `data.policy:data.aether.sets.${version.key}`,
            '--write',
            modulesDir,
          ],
          directory,
        );
        await writeJson(
          join(versionDir, 'params', 'data.json'),
          version.params,
        );
      }
      await writeJson(join(root, 'data.json'), { aether: contents.data });
      const output = join(directory, 'bundle.tar.gz');
      await this.mustSucceed(
        [
          'build',
          '--bundle',
          root,
          '--output',
          output,
          '--revision',
          contents.revision,
          '--ignore',
          '*_test.rego',
        ],
        directory,
      );
      return readFile(output);
    });
  }

  /** OPA's capabilities without the forbidden builtins, as JSON. */
  private restrictedCapabilities(): Promise<string> {
    this.capabilities ??= this.mustSucceed(
      ['capabilities', '--current'],
      tmpdir(),
    ).then((stdout) => {
      const capabilities = JSON.parse(stdout) as {
        builtins: { name: string }[];
      };
      capabilities.builtins = capabilities.builtins.filter(
        (builtin) => !FORBIDDEN_BUILTINS.has(builtin.name),
      );
      return JSON.stringify(capabilities);
    });
    this.capabilities.catch(() => (this.capabilities = undefined));
    return this.capabilities;
  }

  private async writeModules(
    directory: string,
    modules: readonly RegoSource[],
  ): Promise<void> {
    await mkdir(directory, { recursive: true });
    for (const module of modules) {
      const file = join(directory, module.path);
      // The spec's pattern keeps paths inside; this is the backstop.
      if (relative(directory, file).startsWith('..')) {
        throw new Error(`Module path ${module.path} leaves its directory`);
      }
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, module.content);
    }
  }

  /** A module's own path for a file OPA names; base files as `base/…`. */
  private modulePath(file: string, modulesDir: string): string | null {
    if (!file) {
      return null;
    }
    const inModules = relative(modulesDir, file);
    if (!inModules.startsWith('..')) {
      return inModules.split(sep).join('/');
    }
    const inBase = relative(this.options.basePolicies, file);
    if (!inBase.startsWith('..')) {
      return `base/${inBase.split(sep).join('/')}`;
    }
    return null;
  }

  private async inDirectory<T>(
    prefix: string,
    work: (directory: string) => Promise<T>,
  ): Promise<T> {
    const directory = await mkdtemp(join(tmpdir(), prefix));
    try {
      return await work(directory);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }

  private async mustSucceed(args: string[], cwd: string): Promise<string> {
    const run = await this.opa(args, cwd);
    if (run.code !== 0) {
      throw new Error(
        `opa ${args[0]} failed (${run.code}): ${(run.stderr || run.stdout).slice(0, 2000)}`,
      );
    }
    return run.stdout;
  }

  private opa(args: string[], cwd: string): Promise<Run> {
    return new Promise((resolve, reject) => {
      execFile(
        this.options.opaPath,
        args,
        {
          cwd,
          timeout: this.options.timeoutMs,
          maxBuffer: 64 * 1024 * 1024,
          env: { PATH: process.env.PATH ?? '' },
        },
        (error, stdout, stderr) => {
          if (error && typeof error.code !== 'number') {
            // Not started (ENOENT), or stopped by the timeout.
            reject(
              new Error(
                error.killed
                  ? `opa ${args[0]} took longer than ${this.options.timeoutMs} ms`
                  : `opa couldn't be run (${this.options.opaPath}): ${error.message}`,
              ),
            );
            return;
          }
          resolve({ code: error ? Number(error.code) : 0, stdout, stderr });
        },
      );
    });
  }
}

/** OPA's `{"errors": [...]}` output as problems; its text if it isn't that. */
function opaProblems(
  stage: PolicyProblem['stage'],
  run: Run,
  pathOf: (file: string) => string | null,
): PolicyProblem[] {
  try {
    const errors = (
      JSON.parse(run.stdout || run.stderr) as { errors?: OpaError[] }
    ).errors;
    if (Array.isArray(errors) && errors.length > 0) {
      return errors.map((error) => ({
        stage,
        message: error.message ?? 'OPA refused the policy.',
        path: pathOf(error.location?.file ?? ''),
        row: error.location?.row ?? null,
      }));
    }
  } catch {
    // Not JSON: OPA's own words below.
  }
  return [
    {
      stage,
      message:
        (run.stderr || run.stdout).trim().slice(0, 2000) || 'OPA failed.',
      path: null,
      row: null,
    },
  ];
}

/** Failed and erroring tests from `opa test --format json`. */
function testProblems(
  run: Run,
  pathOf: (file: string) => string | null,
): PolicyProblem[] {
  let results: {
    name?: string;
    fail?: boolean;
    error?: { message?: string };
    location?: { file?: string; row?: number };
  }[];
  try {
    results = JSON.parse(run.stdout) as typeof results;
  } catch {
    return run.code === 0 ? [] : opaProblems('test', run, pathOf);
  }
  if (!Array.isArray(results)) {
    return opaProblems('test', run, pathOf);
  }
  const problems = results
    .filter((result) => result.fail || result.error)
    .map((result) => ({
      stage: 'test' as const,
      message: result.error
        ? `${result.name}: ${result.error.message ?? 'error'}`
        : `${result.name} failed`,
      path: pathOf(result.location?.file ?? ''),
      row: result.location?.row ?? null,
    }));
  if (problems.length === 0 && run.code !== 0) {
    return opaProblems('test', run, pathOf);
  }
  return problems;
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value));
}
