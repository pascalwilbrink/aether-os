import { Command, CommanderError, Option } from 'commander';
import { accountCommand } from './commands/account.js';
import { agentCommand } from './commands/agent.js';
import { configCommand } from './commands/config.js';
import { declaredCommands } from './commands/declared.js';
import { knowledgeCommand } from './commands/knowledge.js';
import { organizationCommand } from './commands/organization.js';
import { profileCommand } from './commands/profile.js';
import { projectCommand } from './commands/project.js';
import { servicesCommand } from './commands/services.js';
import { type Deps, earlyFormat } from './commands/run.js';
import { workspaceCommand } from './commands/workspace.js';
import type { GlobalFlags } from './context.js';
import { KeramosError, UsageError } from './errors.js';
import { writeError } from './output.js';

/**
 * A command with actions shows its help when run alone (`keramos agent`), and
 * names the actions when given one it doesn't have.
 */
function helpWhenBare(command: Command): Command {
  return command.allowExcessArguments().action(() => {
    const name = command.args[0];
    if (name === undefined) {
      command.outputHelp();
      return;
    }
    const actions = command.commands.map((sub) => sub.name());
    const what = command.parent
      ? `\`keramos ${command.name()}\` has no action`
      : 'Keramos has no command';
    throw new UsageError(
      `${what} "${name}".`,
      `Try one of: ${actions.join(', ')}. See --help.`,
    );
  });
}

/** Commander's settings don't reach commands added with `addCommand`: apply them to the tree. */
function applyToTree(command: Command, deps: Deps): void {
  command.exitOverride();
  command.configureOutput({
    writeOut: (text) => deps.io.stdout(text),
    writeErr: (text) => deps.io.stderr(text),
  });
  for (const sub of command.commands) applyToTree(sub, deps);
}

/** Every command, registered once (CLAUDE.md, Code: a new resource is one line here). */
export function buildProgram(deps: Deps): Command {
  const program = new Command('keramos')
    .description('The command line of Aether-os')
    .version(deps.version, '-v, --version', 'print the version')
    .option('--profile <name>', 'the platform profile to use (KERAMOS_PROFILE)')
    .option(
      '--organization <slug|id>',
      'the organization to act in (KERAMOS_ORGANIZATION)',
    )
    .option('--project <slug|id>', 'the project to act in (KERAMOS_PROJECT)')
    .addOption(
      new Option('--output <format>', 'text or json (KERAMOS_OUTPUT)').choices([
        'text',
        'json',
      ]),
    )
    .option(
      '--no-input',
      'never prompt; a missing value is an error (also when CI=true or not a terminal)',
    )
    .addHelpText(
      'after',
      '\nEvery command has --help. Local commands change files here; remote ones call the platform.',
    );

  const built = [
    accountCommand(deps),
    organizationCommand(deps),
    workspaceCommand(deps),
    projectCommand(deps),
    agentCommand(deps),
    knowledgeCommand(deps),
    servicesCommand(deps),
    configCommand(deps),
    profileCommand(deps),
  ];
  for (const command of [...built, ...declaredCommands(built)]) {
    program.addCommand(helpWhenBare(command));
  }
  helpWhenBare(program);
  applyToTree(program, deps);
  return program;
}

/** Runs Keramos with these arguments: the exit code (CLAUDE.md, Output and exit codes). */
export async function run(argv: string[], deps: Deps): Promise<number> {
  const program = buildProgram(deps);
  try {
    await program.parseAsync(argv, { from: 'user' });
    return 0;
  } catch (error) {
    // Commander has written its own message (or the help, or the version).
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 2;
    const format = earlyFormat(program.opts<GlobalFlags>(), deps.env);
    if (error instanceof KeramosError) {
      writeError(deps.io, format, error);
      return error.exitCode;
    }
    const message = error instanceof Error ? error.message : String(error);
    writeError(
      deps.io,
      format,
      new KeramosError(`Unexpected error: ${message}`, 1),
    );
    return 1;
  }
}
