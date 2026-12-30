import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { createFixture, type FixturePackage } from './fixture.js';
import { createProgram, FaberError } from './program.js';
import { noPrompts, type Prompts } from './prompts.js';

// alpha: a NestJS service like Aether-os's (a database, the bus, a Pistis
// client, a call to beta, a secret, a required setting, a refinement).
const ALPHA_ENV = `z.object({
  NODE_ENV: z.enum(['development', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4001),
  DATABASE_URL: z.url({ protocol: /^postgres$/ }),
  RABBITMQ_URL: z.url({ protocol: /^amqps?$/ }),
  PISTIS_ISSUER: z.url(),
  PISTIS_JWKS: z.string().optional(),
  PISTIS_CLIENT_ID: z.string().default('alpha'),
  PISTIS_CLIENT_SECRET: z.string().min(16),
  BETA_URL: z.url(),
  REGION: z.enum(['eu', 'us']),
  BATCH_SIZE: z.coerce.number().int().min(1).default(10),
  IRIS_URL: z.url().default('http://localhost:3000'),
  SMTP_URL: z.string().optional(),
  MAIL: z.enum(['none', 'smtp']).default('none'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().default(600),
}).refine((env) => env.MAIL !== 'smtp' || env.SMTP_URL, {
  message: 'SMTP_URL is required with MAIL=smtp',
  path: ['SMTP_URL'],
})`;

const BETA_ENV = `z.object({
  PORT: z.coerce.number().default(4002),
  PISTIS_ISSUER: z.url(),
})`;

const BETA_DESCRIPTOR = `service: beta
kind: nest-service
port: 4002
image: aether-os/beta
replicas: { min: 1, max: 1 }
resources: { cpu: 100m, memory: 128Mi }
`;

const ALPHA: FixturePackage = {
  path: 'alpha',
  env: ALPHA_ENV,
  scripts: { 'migration:run': 'typeorm migration:run' },
};
const BETA: FixturePackage = {
  path: 'beta',
  env: BETA_ENV,
  descriptor: BETA_DESCRIPTOR,
};
const WEB: FixturePackage = {
  path: 'ui/web',
  dependencies: { next: '*' },
};

/** Answers questions from a table; an unexpected one fails the test. */
const answering = (answers: Record<string, string>): Prompts =>
  ({
    text: (message, defaultValue) => {
      const key = Object.keys(answers).find((part) => message.includes(part));
      if (key !== undefined) return Promise.resolve(answers[key]);
      if (defaultValue !== undefined) return Promise.resolve(defaultValue);
      return Promise.reject(new Error(`Unexpected question: ${message}`));
    },
    select: <T extends string>(
      message: string,
      choices: { value: T }[],
    ): Promise<T> => {
      const key = Object.keys(answers).find((part) => message.includes(part));
      const value = choices.find((c) => key && c.value === answers[key]);
      return value
        ? Promise.resolve(value.value)
        : Promise.reject(new Error(`Unexpected question: ${message}`));
    },
  }) satisfies Prompts;

describe('faber on a workspace', () => {
  let root: string;
  let remove: () => Promise<void>;
  let printed: string[];

  const run = (args: string[], prompts: Prompts = noPrompts) =>
    createProgram(prompts, { cwd: root, print: (line) => printed.push(line) })
      .exitOverride()
      .parseAsync(args, { from: 'user' });

  /** `faber check`, after `faber image` wrote every Dockerfile. */
  const check = async (args: string[] = []) => {
    await run(['image']);
    printed = [];
    await run(['check', ...args]);
  };

  const setUp = async (packages: FixturePackage[]) => {
    ({ root, remove } = await createFixture(packages));
  };

  beforeEach(() => {
    printed = [];
  });

  afterEach(async () => {
    await remove?.();
  });

  describe('init', () => {
    it('writes a descriptor from what the service declares', async () => {
      await setUp([ALPHA, BETA, WEB]);
      await run(
        ['init', 'alpha', '--host', 'alpha'],
        answering({ REGION: 'eu' }),
      );

      const written = await readFile(join(root, 'alpha/faber.yaml'), 'utf8');
      expect(written).toMatchSnapshot();
      expect(printed).toEqual([
        'Wrote alpha/faber.yaml: review it, then faber check alpha',
      ]);
      // What it wrote passes its own check.
      await check(['alpha']);
    });

    it('asks about the route unless told, and an internal service has none', async () => {
      await setUp([ALPHA, BETA]);
      const asked: string[] = [];
      await run(['init', 'alpha'], {
        ...noPrompts,
        text: (message, defaultValue) => {
          asked.push(message);
          return message.includes('REGION')
            ? Promise.resolve('us')
            : Promise.resolve(defaultValue ?? '');
        },
      });
      expect(asked).toEqual([
        "alpha's public host under the stack's domain (empty for an internal service)",
        'alpha needs REGION: its value',
      ]);
      expect(
        await readFile(join(root, 'alpha/faber.yaml'), 'utf8'),
      ).not.toContain('route:');
    });

    it('needs every answer given in CI', async () => {
      await setUp([ALPHA, BETA]);
      await expect(run(['init', 'alpha', '--internal'])).rejects.toThrow(
        'An answer is needed: alpha needs REGION: its value',
      );
      expect(existsSync(join(root, 'alpha/faber.yaml'))).toBe(false);
    });

    it('refuses to overwrite a descriptor, a Next.js app and an unbuilt service', async () => {
      await setUp([ALPHA, BETA, WEB, { path: 'gamma' }]);
      await expect(run(['init', 'beta', '--internal'])).rejects.toThrow(
        'beta/faber.yaml exists already',
      );
      await expect(run(['init', 'web', '--internal'])).rejects.toThrow(
        'web is a next-app',
      );
      await expect(run(['init', 'gamma', '--internal'])).rejects.toThrow(
        "gamma isn't built",
      );
      await expect(run(['init', 'delta', '--internal'])).rejects.toThrow(
        'No service delta in the workspace (services: alpha, beta, web, gamma)',
      );
    });
  });

  describe('check', () => {
    const alpha = (body: string): FixturePackage => ({
      ...ALPHA,
      descriptor: `service: alpha
kind: nest-service
port: 4001
image: aether-os/alpha
replicas: { min: 2, max: 4 }
resources: { cpu: 250m, memory: 512Mi }
${body}`,
    });
    const valid = `database: alpha
bus: true
pistisClient: alpha
calls: [beta]
config:
  REGION: eu
secrets:
  PISTIS_CLIENT_SECRET: platform/pistis-clients/alpha
`;

    it('passes a descriptor that covers the service, with warnings', async () => {
      await setUp([alpha(valid), BETA]);
      await check();
      expect(printed).toEqual([
        '✓ alpha',
        '    warning: IRIS_URL defaults to "http://localhost:3000"; set it in config for a deployment',
        '✓ beta',
      ]);
    });

    it('reports what doesn’t match the service', async () => {
      await setUp([
        alpha(`database: alpha
pistisClient: alpha
calls: [beta, gamma]
config:
  REGION: mars
  PORT: "80"
  UNKNOWN: x
  SERVICE_TOKEN: abc
  PISTIS_JWKS: "{}"
secrets:
  PISTIS_CLIENT_SECRET: platform/pistis-clients/alpha
  UNKNOWN: platform/services/alpha/unknown
`),
        BETA,
      ]);
      await expect(check(['alpha'])).rejects.toThrow(
        'faber check: 1 of 1 service failed',
      );
      expect(printed).toEqual([
        '✗ alpha',
        '    error: config.PORT: the deployment sets it (the descriptor’s port); remove it',
        "    error: config.UNKNOWN: alpha doesn't read UNKNOWN",
        "    error: config.SERVICE_TOKEN: alpha doesn't read SERVICE_TOKEN",
        "    error: secrets.UNKNOWN: alpha doesn't read UNKNOWN",
        '    error: UNKNOWN is in both config and secrets',
        '    error: config.SERVICE_TOKEN: looks like a secret; put its OpenBao path under secrets',
        '    error: PISTIS_JWKS is for tests and offline development only',
        '    error: alpha reads RABBITMQ_URL: set bus',
        '    error: calls: gamma has no descriptor (faber init gamma)',
        "    error: calls: alpha doesn't read GAMMA_URL",
        expect.stringMatching(/^ {4}error: REGION: Invalid option/),
        '    warning: IRIS_URL defaults to "http://localhost:3000"; set it in config for a deployment',
      ]);
    });

    it('names a required variable nobody sets, and a service to call', async () => {
      await setUp([
        alpha(`database: alpha
bus: true
pistisClient: alpha
config:
  IRIS_URL: https://iris.example.com
`),
        BETA,
      ]);
      await expect(check(['alpha'])).rejects.toBeInstanceOf(FaberError);
      expect(printed.slice(1)).toEqual([
        expect.stringMatching(
          /^ {4}error: PISTIS_CLIENT_SECRET: .* \(set it in config or secrets\)$/,
        ),
        expect.stringMatching(
          /^ {4}error: BETA_URL: .* \(add beta to calls\)$/,
        ),
        expect.stringMatching(
          /^ {4}error: REGION: .* \(set it in config or secrets\)$/,
        ),
      ]);
    });

    it("runs the service's own refinements, once its fields are valid", async () => {
      await setUp([
        alpha(valid.replace('  REGION: eu\n', '  REGION: eu\n  MAIL: smtp\n')),
        BETA,
      ]);
      await expect(check(['alpha'])).rejects.toBeInstanceOf(FaberError);
      expect(printed[1]).toBe(
        '    error: SMTP_URL: SMTP_URL is required with MAIL=smtp (set it in config or secrets)',
      );

      // A secret only needs to be there: its value comes from OpenBao.
      await remove();
      printed = [];
      await setUp([
        alpha(
          `${valid.replace('  REGION: eu\n', '  REGION: eu\n  MAIL: smtp\n')}  SMTP_URL: platform/services/alpha/smtp-url\n`,
        ),
        BETA,
      ]);
      await check(['alpha']);
      expect(printed[0]).toBe('✓ alpha');
    });

    it('refuses an invalid descriptor, and a service without one', async () => {
      await setUp([alpha('bus: yes\nsecrets:\n  KEY: hunter2\n'), BETA]);
      await expect(run(['check'])).rejects.toThrow(
        /alpha\/faber\.yaml isn't a valid descriptor:\n {2}bus: .*\n {2}secrets\.KEY: an OpenBao path/,
      );
      await remove();
      await setUp([ALPHA, BETA]);
      await expect(run(['check', 'alpha'])).rejects.toThrow(
        'alpha has no faber.yaml (faber init alpha)',
      );
    });
  });

  describe('image', () => {
    // Everything an image can add, in an order unlike the output's.
    const GAMMA: FixturePackage = {
      path: 'gamma',
      env: `z.object({ PORT: z.coerce.number().default(4002), DATABASE_URL: z.url() })`,
      files: { 'policies/base/base.rego': 'package base\n' },
      descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'gamma')}database: gamma
build:
  tools:
    opa:
      image: openpolicyagent/opa
      version: 1.4.2
      variant: static
      path: /opa
      why: checks policies, at the platform OPA's version.
    cue: { image: cuelang/cue, version: 0.9.0, path: /usr/bin/cue, why: validates configuration files. }
  packages:
    git: clones repositories.
    ca-certificates: HTTPS to their hosts.
  files:
    policies: the base policies, read from there.
  notes:
    - "Needs a Docker engine: give it DOCKER_HOST."
`,
    };

    it('writes each Dockerfile from the template, and leaves a current one alone', async () => {
      await setUp([BETA, GAMMA]);
      await run(['image']);
      expect(printed).toEqual([
        'Wrote beta/Dockerfile',
        'Wrote gamma/Dockerfile',
      ]);
      expect(
        await readFile(join(root, 'beta/Dockerfile'), 'utf8'),
      ).toMatchSnapshot('a service as the template has it');
      expect(
        await readFile(join(root, 'gamma/Dockerfile'), 'utf8'),
      ).toMatchSnapshot('with packages, files, tools and notes');

      printed = [];
      await run(['image', 'gamma']);
      expect(printed).toEqual(['gamma/Dockerfile is current']);
      await run(['check']);
    });

    it('fails the check for a Dockerfile edited by hand, missing, or a directory the service lacks', async () => {
      await setUp([BETA, GAMMA]);
      await run(['image']);
      await writeFile(join(root, 'beta/Dockerfile'), 'FROM scratch\n');
      await rm(join(root, 'gamma/Dockerfile'));
      await rm(join(root, 'gamma/policies'), { recursive: true });
      printed = [];
      await expect(run(['check'])).rejects.toThrow(
        'faber check: 2 of 2 services failed',
      );
      expect(printed).toEqual([
        '✗ beta',
        "    error: Dockerfile isn't what faber image writes (faber image beta, and change the descriptor's build rather than the file)",
        '✗ gamma',
        '    error: build.files: gamma has no directory policies',
        '    error: Dockerfile is missing (faber image gamma)',
      ]);
    });

    it('refuses a service without a descriptor', async () => {
      await setUp([ALPHA, BETA]);
      await expect(run(['image', 'alpha'])).rejects.toThrow(
        'alpha has no faber.yaml (faber init alpha)',
      );
    });
  });

  describe('generate', () => {
    // pistis: public, reads OpenBao; gamma: a database and a secret.
    const PISTIS: FixturePackage = {
      path: 'pistis',
      env: `z.object({ PORT: z.coerce.number().default(4003), OPENBAO_ADDR: z.url(), OPENBAO_TOKEN: z.string() })`,
      descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'pistis')}route: { host: auth, path: / }\n`,
    };
    const GAMMA: FixturePackage = {
      path: 'gamma',
      env: `z.object({ PORT: z.coerce.number().default(4004), DATABASE_URL: z.url(), PISTIS_ISSUER: z.url(), API_SECRET: z.string() })`,
      descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'gamma')}database: gamma\nsecrets:\n  API_SECRET: platform/services/gamma/api-secret\n`,
    };
    const deployed = async (path: string) =>
      readFile(join(root, 'deploy', path), 'utf8');

    it('asks for the target once, writes the platform and the services, and keeps them current', async () => {
      await setUp([PISTIS, GAMMA]);
      await run(['image']);
      printed = [];
      await run(['generate', 'gamma'], answering({ Docker: 'kubernetes' }));
      expect(printed).toEqual([
        'Wrote deploy/settings.yaml',
        'Wrote deploy/platform/Pulumi.yaml',
        'Wrote deploy/platform/index.ts',
        'Wrote deploy/platform/BOOTSTRAP.md',
        'Wrote deploy/platform/RESTORE.md',
        'Wrote deploy/platform/drill.sh',
        'Wrote deploy/services/gamma/Pulumi.yaml',
        'Wrote deploy/services/gamma/index.ts',
      ]);
      for (const path of [
        'settings.yaml',
        'platform/Pulumi.yaml',
        'platform/index.ts',
        'platform/BOOTSTRAP.md',
        'platform/RESTORE.md',
        'platform/drill.sh',
        'services/gamma/Pulumi.yaml',
        'services/gamma/index.ts',
      ]) {
        expect(await deployed(path)).toMatchSnapshot(path);
      }

      // The target is kept: nothing is asked, and the services are refreshed.
      printed = [];
      await run(['generate']);
      expect(printed.every((line) => line.endsWith('is current'))).toBe(true);
      expect(printed).toHaveLength(8);

      printed = [];
      await run(['check']);
      expect(printed).toContain('✓ deploy/ (kubernetes)');
    });

    it('fails the check when a generated file is out of date, and changes target only when told', async () => {
      await setUp([PISTIS, GAMMA]);
      await run(['image']);
      await run(['generate', '--all', '--target', 'docker']);
      expect(await deployed('settings.yaml')).toContain('target: docker');
      expect(existsSync(join(root, 'deploy/services/pistis/index.ts'))).toBe(
        true,
      );

      await writeFile(
        join(root, 'deploy/services/gamma/index.ts'),
        '// mine\n',
      );
      printed = [];
      await expect(run(['check'])).rejects.toThrow(
        'faber check: deploy/ is out of date',
      );
      expect(printed).toContain(
        '    error: deploy/services/gamma/index.ts is out of date (faber generate)',
      );
      printed = [];
      await expect(run(['check', 'pistis'])).resolves.toBeDefined();
      expect(printed).toContain('✓ deploy/ (docker)');

      await run(['generate', '--target', 'kubernetes']);
      expect(await deployed('platform/index.ts')).toContain(
        "target: 'kubernetes'",
      );
      await expect(run(['generate', '--target', 'aws'])).rejects.toThrow(
        '--target aws: one of docker, kubernetes',
      );
    });

    it('diffs what generate would change, writing nothing', async () => {
      await setUp([PISTIS, GAMMA]);
      await expect(run(['diff', 'gamma'])).rejects.toThrow(
        'faber diff: no deploy/settings.yaml yet: pass --target, or run faber generate first',
      );

      // Before anything is generated, every file is new.
      printed = [];
      await run(['diff', 'gamma', '--target', 'docker']);
      expect(printed).toContain('--- /dev/null');
      expect(printed).toContain('+++ b/deploy/services/gamma/index.ts');
      expect(printed).toContain('+target: docker');
      expect(existsSync(join(root, 'deploy'))).toBe(false);

      await run(['generate', 'gamma', '--target', 'docker']);
      printed = [];
      await run(['diff']);
      expect(printed).toEqual(['No changes under deploy/ (docker)']);

      // A hand edit shows as a hunk turning it back.
      const program = join(root, 'deploy/services/gamma/index.ts');
      const text = await readFile(program, 'utf8');
      const lines = text.split('\n');
      await writeFile(program, ['// mine', ...lines.slice(1)].join('\n'));
      printed = [];
      await run(['diff']);
      expect(printed.slice(0, 3)).toEqual([
        '--- a/deploy/services/gamma/index.ts',
        '+++ b/deploy/services/gamma/index.ts',
        '@@ -1,4 +1,4 @@',
      ]);
      expect(printed[3]).toBe('-// mine');
      expect(printed[4]).toBe(`+${lines[0]}`);
      expect(await readFile(program, 'utf8')).toContain('// mine');

      // Another target changes the settings and the platform, not the services.
      printed = [];
      await run(['diff', '--target', 'kubernetes']);
      expect(printed).toContain('-target: docker');
      expect(printed).toContain('+target: kubernetes');
      expect(printed).toContain('+++ b/deploy/platform/index.ts');
    });

    it('notes a program left for a service without a descriptor', async () => {
      await setUp([PISTIS, GAMMA]);
      await run(['generate', '--all', '--target', 'docker']);
      await rm(join(root, 'gamma/faber.yaml'));
      printed = [];
      await run(['diff']);
      expect(printed).toContain(
        'deploy/services/gamma has no faber.yaml any more: generate leaves it, remove it',
      );
      expect(printed).not.toContain('No changes under deploy/ (docker)');
    });

    it('needs the target in CI, and Pistis with a route', async () => {
      await setUp([PISTIS, GAMMA]);
      await expect(run(['generate', 'gamma'])).rejects.toThrow(
        'An answer is needed',
      );
      await setUp([GAMMA]);
      await expect(
        run(['generate', 'gamma', '--target', 'docker']),
      ).rejects.toThrow('Pistis needs a descriptor with a route');
    });
  });

  describe('apps', () => {
    // web: a Next.js app like Iris (its variables in .env.example), calling
    // beta; beta links back to it (WEB_URL).
    const ENV_EXAMPLE = [
      '# web (lib/config.ts)',
      'PISTIS_ISSUER=http://localhost:4003/oidc',
      'WEB_CLIENT_ID=web',
      'WEB_URL=http://localhost:4000',
      'WEB_SESSION_SECRET=change-me',
      'BETA_URL=http://localhost:4002',
      '# TRACES_URL=http://localhost:16686',
      '',
    ].join('\n');
    const WEB_DESCRIPTOR = `service: web
kind: next-app
port: 4000
image: aether-os/web
replicas: { min: 1, max: 1 }
resources: { cpu: 100m, memory: 128Mi }
pistisClient: web
calls: [beta]
route: { host: app, path: / }
secrets:
  WEB_SESSION_SECRET: platform/services/web/web-session-secret
`;
    const app = (descriptor: string, files = {}): FixturePackage => ({
      ...WEB,
      descriptor,
      files: {
        '.env.example': ENV_EXAMPLE,
        Dockerfile: 'FROM node\n',
        ...files,
      },
    });
    const LINKING_BETA: FixturePackage = {
      path: 'beta',
      env: `z.object({ PORT: z.coerce.number().default(4002), PISTIS_ISSUER: z.url(), WEB_URL: z.url() })`,
      descriptor: `${BETA_DESCRIPTOR}calls: [web]\n`,
    };

    it('checks an app against its .env.example, and leaves its Dockerfile alone', async () => {
      await setUp([LINKING_BETA, app(WEB_DESCRIPTOR)]);
      await check();
      expect(printed).toEqual(['✓ beta', '✓ web']);
      expect(await readFile(join(root, 'ui/web/Dockerfile'), 'utf8')).toBe(
        'FROM node\n',
      );
      printed = [];
      await run(['image', 'web']);
      expect(printed).toEqual([
        "ui/web/Dockerfile is an app's, written by hand",
      ]);
    });

    it('reports what an app’s descriptor gets wrong', async () => {
      await setUp([
        BETA,
        app(
          WEB_DESCRIPTOR.replace('calls: [beta]\n', '')
            .replace('route: { host: app, path: / }\n', '')
            .replace('pistisClient: web', 'pistisClient: { id: web }')
            .replace('kind: next-app', 'kind: next-app\ndatabase: web'),
          { Dockerfile: undefined },
        ),
      ]);
      await expect(check(['web'])).rejects.toThrow(FaberError);
      expect(printed).toEqual([
        '✗ web',
        '    error: route: an app needs a public route',
        '    error: pistisClient: an app’s client is public, with no permissions or token exchange: give its id only',
        "    error: database: web doesn't read DATABASE_URL",
        '    error: BETA_URL: is needed in production (.env.example sets it) (add beta to calls)',
        '    error: Dockerfile is missing',
      ]);
    });

    it('gives Pistis every client, and deploys an app after nothing it links to', async () => {
      const pistis: FixturePackage = {
        path: 'pistis',
        env: `z.object({ PORT: z.coerce.number().default(4003), PISTIS_CLIENTS: z.string() })`,
        descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'pistis')}route: { host: auth, path: / }\n`,
      };
      const themis: FixturePackage = {
        path: 'themis',
        env: `z.object({ PORT: z.coerce.number().default(4016), PISTIS_CLIENT_ID: z.string(), PISTIS_CLIENT_SECRET: z.string() })`,
        descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'themis').replace('port: 4002', 'port: 4016')}pistisClient: { id: themis, permissions: [platform:read, model:invoke], tokenExchange: [task-token] }\nsecrets:\n  PISTIS_CLIENT_SECRET: platform/pistis-clients/themis\n`,
      };
      await setUp([LINKING_BETA, app(WEB_DESCRIPTOR), pistis, themis]);
      await run(['image']);
      await run(['generate', '--all', '--target', 'docker']);
      expect(
        await readFile(join(root, 'deploy/services/pistis/index.ts'), 'utf8'),
      ).toMatchSnapshot('pistis');
      const platform = await readFile(
        join(root, 'deploy/platform/index.ts'),
        'utf8',
      );
      expect(platform).toContain('  themisPort: 4016,');
      expect(
        await readFile(join(root, 'deploy/platform/BOOTSTRAP.md'), 'utf8'),
      ).toContain('| `platform/pistis-clients/opa` | platform (OPA) |');

      // beta calls web and web calls beta: a link, not an order.
      printed = [];
      await run(['list', '--order']);
      expect(printed).toEqual(['beta', 'pistis', 'themis', 'web']);
    });
  });

  describe('mobile apps', () => {
    const PISTIS: FixturePackage = {
      path: 'pistis',
      env: `z.object({ PORT: z.coerce.number().default(4003), PISTIS_CLIENTS: z.string() })`,
      descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', 'pistis')}route: { host: auth, path: / }\n`,
    };
    const WEB_APP: FixturePackage = {
      ...WEB,
      descriptor: `service: web
kind: next-app
port: 4000
image: aether-os/web
replicas: { min: 1, max: 1 }
resources: { cpu: 100m, memory: 128Mi }
pistisClient: web
route: { host: app, path: / }
`,
      files: {
        '.env.example':
          'PISTIS_ISSUER=http://localhost:4003/oidc\nWEB_CLIENT_ID=web\nWEB_URL=http://localhost:4000\n',
        Dockerfile: 'FROM node\n',
      },
    };
    const phone = async (descriptor: string) => {
      await mkdir(join(root, 'apps/phone'), { recursive: true });
      await writeFile(join(root, 'apps/phone/faber.yaml'), descriptor);
    };

    it('writes a mobile app’s client into Pistis’s program, and checks and lists it', async () => {
      await setUp([PISTIS, WEB_APP]);
      await phone(
        'service: phone\nkind: mobile-app\npistisClient: aether-phone\nappLinks: web\nredirectScheme: dev.example.phone\n',
      );
      await run(['image']);
      await run(['generate', '--all', '--target', 'docker']);
      const program = await readFile(
        join(root, 'deploy/services/pistis/index.ts'),
        'utf8',
      );
      expect(program).toContain("id: 'aether-phone'");
      expect(program).toContain("kind: 'native'");
      expect(program).toContain("redirectScheme: 'dev.example.phone'");
      printed = [];
      await check();
      expect(printed).toContain('✓ phone (mobile app)');
      expect(printed).toContain('✓ deploy/ (docker)');
      printed = [];
      await run(['list']);
      expect(printed.at(-1)).toMatch(
        /^phone\s+mobile-app\s+-\s+-\s+\(App Links on web\)/,
      );
    });

    it('refuses App Links on something that isn’t an app, and a descriptor in the wrong place', async () => {
      await setUp([PISTIS, WEB_APP]);
      await phone(
        'service: phone\nkind: mobile-app\npistisClient: aether-phone\nappLinks: pistis\n',
      );
      await expect(check()).rejects.toThrow(FaberError);
      expect(printed).toContain('✗ phone (mobile app)');
      await phone(
        'service: tablet\nkind: mobile-app\npistisClient: aether-phone\nappLinks: web\n',
      );
      await expect(check()).rejects.toThrow(/its directory is phone/);
    });
  });

  describe('list', () => {
    const service = (name: string, calls: string[]): FixturePackage => ({
      path: name,
      env: BETA_ENV,
      descriptor: `${BETA_DESCRIPTOR.replaceAll('beta', name)}calls: [${calls.join(', ')}]\n`,
    });

    it('lists the services, and the order to deploy them in', async () => {
      await setUp([
        service('kairos', ['ergon', 'polis']),
        service('ergon', ['polis']),
        service('polis', []),
        service('agora', ['polis']),
      ]);
      await run(['list']);
      expect(printed).toEqual([
        'SERVICE  KIND          PORT  DATABASE  ROUTE  CALLS',
        'agora    nest-service  4002  -         -      polis',
        'ergon    nest-service  4002  -         -      polis',
        'kairos   nest-service  4002  -         -      ergon,polis',
        'polis    nest-service  4002  -         -      -',
      ]);
      printed = [];
      await run(['list', '--order']);
      expect(printed).toEqual(['polis', 'agora', 'ergon', 'kairos']);
    });

    it('refuses an order when services call each other in a cycle', async () => {
      await setUp([
        service('a', ['b']),
        service('b', ['c']),
        service('c', ['a']),
      ]);
      await expect(run(['list', '--order'])).rejects.toThrow(
        'The services call each other in a cycle: a → b → c → a',
      );
    });
  });
});
