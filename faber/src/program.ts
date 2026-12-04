import { Command } from 'commander';

import type { Prompts } from './prompts.js';

/** A command that's declared but not built yet (CLAUDE.md, Roadmap). */
export class NotImplementedError extends Error {
  constructor(command: string) {
    super(`faber ${command}: not implemented yet (faber/CLAUDE.md, Roadmap)`);
  }
}

const notImplemented = (command: string) => (): never => {
  throw new NotImplementedError(command);
};

/**
 * Faber's command line (commander; questions through inquirer, `Prompts`).
 * A scaffold: every command is declared with its arguments and options, and
 * none does its work yet.
 */
export function createProgram(prompts: Prompts): Command {
  const program = new Command('faber')
    .description(
      'Generates Pulumi TypeScript programs that deploy Aether-os services',
    )
    .version('0.0.1');

  program
    .command('init')
    .description('Write <service>/faber.yaml from the repository')
    .argument('[service]', 'the service (asked for when left out)')
    .action(async (service?: string) => {
      const name = service ?? (await prompts.text('Which service?'));
      notImplemented(`init ${name}`)();
    });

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
      'Validate the descriptors and fail when generated files are out of date',
    )
    .argument('[services...]')
    .action(notImplemented('check'));

  program
    .command('diff')
    .description('Show what generate would change, without writing')
    .argument('[services...]')
    .action(notImplemented('diff'));

  program
    .command('list')
    .description('List the services with a descriptor')
    .option('--order', 'in deployment order')
    .action(notImplemented('list'));

  return program;
}
