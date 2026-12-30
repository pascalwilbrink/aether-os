import type { Command } from 'commander';
import { globalConfigPath } from '../config/files.js';
import { type Context, type GlobalFlags, resolveContext } from '../context.js';
import { type Io, Output, type OutputFormat } from '../output.js';

/** What a run of Keramos is given: its environment, never globals (tests pass their own). */
export interface Deps {
  readonly io: Io;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly platform: NodeJS.Platform;
  readonly home: string;
  readonly version: string;
}

/** What a command's handler gets: the resolved context and where to write. */
export interface Run {
  readonly deps: Deps;
  readonly context: Context;
  readonly output: Output;
  /** The command's own options, with the global ones. */
  readonly options: Record<string, unknown>;
}

/** The output format before the context is resolved (for errors resolving it). */
export function earlyFormat(
  flags: GlobalFlags,
  env: NodeJS.ProcessEnv,
): OutputFormat {
  return (flags.output ?? env.KERAMOS_OUTPUT) === 'json' ? 'json' : 'text';
}

/** A command's action: resolves the context, then runs the handler with it. */
export function action(
  deps: Deps,
  handler: (run: Run, ...args: string[]) => void | Promise<void>,
): (...args: unknown[]) => Promise<void> {
  return async (...args: unknown[]) => {
    const command = args[args.length - 1] as Command;
    const options = command.optsWithGlobals();
    const context = resolveContext({
      flags: options as GlobalFlags,
      env: deps.env,
      cwd: deps.cwd,
      globalConfigPath: globalConfigPath(deps.env, deps.platform, deps.home),
    });
    const output = new Output(deps.io, context.output.value);
    const positional = args.slice(0, -2) as string[];
    await handler({ deps, context, output, options }, ...positional);
  };
}
