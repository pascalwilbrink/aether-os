import { Command } from 'commander';
import { readGlobalConfig, writeGlobalConfig } from '../config/files.js';
import { LOCAL_PROFILE, zDomain, zProfileName } from '../config/schemas.js';
import { UsageError } from '../errors.js';
import { table } from '../output.js';
import { action, type Deps } from './run.js';

function checkName(name: string): string {
  const parsed = zProfileName.safeParse(name);
  if (!parsed.success)
    throw new UsageError(
      `Profile name "${name}": ${parsed.error.issues[0]?.message}`,
    );
  return parsed.data;
}

/**
 * Profiles: one per platform (local development, staging, production), one of
 * them current. `local` always exists: without a domain, every service is on
 * localhost at its development port.
 */
export function profileCommand(deps: Deps): Command {
  const profile = new Command('profile').description(
    'Platforms Keramos knows, one current (local: changes only your configuration)',
  );

  profile
    .command('list')
    .description('List the profiles, marking the current one')
    .action(
      action(deps, ({ context, output }) => {
        const profiles = context.globalConfig.profiles ?? {};
        const names = [
          ...new Set([LOCAL_PROFILE, ...Object.keys(profiles)]),
        ].sort();
        const current = context.globalConfig.currentProfile ?? LOCAL_PROFILE;
        const items = names.map((name) => ({
          name,
          current: name === current,
          domain: profiles[name]?.domain ?? null,
        }));
        output.result({ items }, () =>
          table(
            ['', 'NAME', 'PLATFORM'],
            items.map((item) => [
              item.current ? '*' : '',
              item.name,
              item.domain ?? 'local development (localhost)',
            ]),
          ),
        );
      }),
    );

  profile
    .command('create')
    .description('Add a profile for a platform')
    .argument('<name>')
    .option(
      '--domain <domain>',
      "the platform's domain: each service at https://<host>.<domain>",
    )
    .option('--use', 'make it the current profile')
    .addHelpText(
      'after',
      '\nExample:\n  keramos profile create production --domain aether.example.com --use',
    )
    .action(
      action(deps, ({ context, output, options }, rawName = '') => {
        const name = checkName(rawName);
        const global = readGlobalConfig(context.globalConfigPath);
        if (global.profiles?.[name] || name === LOCAL_PROFILE) {
          throw new UsageError(
            `The profile "${name}" exists already.`,
            'Change it with `keramos config set --profile`.',
          );
        }
        let domain: string | undefined;
        if (typeof options.domain === 'string') {
          const parsed = zDomain.safeParse(options.domain);
          if (!parsed.success)
            throw new UsageError(
              `--domain: ${parsed.error.issues[0]?.message}`,
            );
          domain = parsed.data;
        }
        writeGlobalConfig(context.globalConfigPath, {
          ...global,
          ...(options.use ? { currentProfile: name } : {}),
          profiles: { ...global.profiles, [name]: domain ? { domain } : {} },
        });
        output.note(
          `Created the profile ${name}${options.use ? ', now current' : ''}.`,
        );
      }),
    );

  profile
    .command('use')
    .description('Make a profile the current one')
    .argument('<name>')
    .action(
      action(deps, ({ context, output }, rawName = '') => {
        const name = checkName(rawName);
        const global = readGlobalConfig(context.globalConfigPath);
        if (!global.profiles?.[name] && name !== LOCAL_PROFILE) {
          throw new UsageError(
            `There's no profile "${name}".`,
            'Run `keramos profile list`.',
          );
        }
        writeGlobalConfig(context.globalConfigPath, {
          ...global,
          currentProfile: name,
        });
        output.note(`Now using the profile ${name}.`);
      }),
    );

  profile
    .command('delete')
    .description(
      'Remove a profile and its settings (local returns to its defaults)',
    )
    .argument('<name>')
    .action(
      action(deps, ({ context, output }, rawName = '') => {
        const name = checkName(rawName);
        const global = readGlobalConfig(context.globalConfigPath);
        if (!global.profiles?.[name]) {
          throw new UsageError(
            `There's no profile "${name}" to delete.`,
            'Run `keramos profile list`.',
          );
        }
        const { [name]: _removed, ...profiles } = global.profiles;
        const wasCurrent = global.currentProfile === name;
        writeGlobalConfig(context.globalConfigPath, {
          ...(wasCurrent || !global.currentProfile
            ? {}
            : { currentProfile: global.currentProfile }),
          profiles,
        });
        output.note(
          `Deleted the profile ${name}.${wasCurrent && name !== LOCAL_PROFILE ? ` The current profile is ${LOCAL_PROFILE} again.` : ''}`,
        );
      }),
    );

  return profile;
}
