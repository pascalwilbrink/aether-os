import { Command } from 'commander';
import { NotImplementedError } from '../errors.js';

interface Declared {
  readonly resource: string;
  readonly description: string;
  readonly actions: readonly {
    readonly name: string;
    readonly description: string;
    /** Local actions change files here; remote ones call the platform. */
    readonly local?: boolean;
    /** What it waits for: a roadmap step or an open question. */
    readonly waitsFor: string;
  }[];
}

/**
 * The commands of the design (CLAUDE.md, Command structure) not built yet:
 * listed in help, each failing with exit code 2 and what it waits for.
 * Building one moves it into a resource's own file.
 */
export const DECLARED: readonly Declared[] = [
  {
    resource: 'account',
    description: 'Signing in to Aether-os through Pistis',
    actions: [
      {
        name: 'create',
        description: 'Create an account in Pistis',
        waitsFor: 'open question 2 (Pistis has no self-service sign-up)',
      },
    ],
  },
  {
    resource: 'knowledge',
    description: "The project's knowledge in Seshat",
    actions: [
      {
        name: 'sync',
        description: 'Sync a local knowledge/ directory',
        local: true,
        waitsFor: 'open question 4 (what syncing means)',
      },
    ],
  },
];

/**
 * Adds the declared actions to the resources built already (`built`), and
 * returns the resources that have none built yet.
 */
export function declaredCommands(built: readonly Command[]): Command[] {
  const added: Command[] = [];
  for (const declared of DECLARED) {
    let resource = built.find((c) => c.name() === declared.resource);
    if (!resource) {
      resource = new Command(declared.resource).description(
        declared.description,
      );
      added.push(resource);
    }
    for (const entry of declared.actions) {
      resource
        .command(entry.name)
        .description(
          `${entry.description} (${entry.local ? 'local' : 'remote'}; not implemented yet)`,
        )
        .allowUnknownOption()
        .allowExcessArguments()
        .action(() => {
          throw new NotImplementedError(
            `${declared.resource} ${entry.name}`,
            entry.waitsFor,
          );
        });
    }
  }
  return added;
}
