import type { Command } from 'commander';
import { Credentials, isId, resourceFor } from '../auth/credentials.js';
import { type Agora, HttpAgora } from '../clients/agora/index.js';
import {
  type Hephaestus,
  HttpHephaestus,
} from '../clients/hephaestus/index.js';
import { HttpLoculus, type Loculus } from '../clients/loculus/index.js';
import { HttpPistisApi, type PistisApi } from '../clients/pistis/index.js';
import { HttpPolis, type Polis } from '../clients/polis/index.js';
import { HttpSeshat, type Seshat } from '../clients/seshat/index.js';
import { resolveOrganization } from '../organizations.js';
import { Pistis } from '../auth/pistis.js';
import type { TokenStore } from '../auth/token-store.js';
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
  /** Where sign-ins are kept: the operating system's credential store. */
  readonly tokenStore: TokenStore;
  /** Opens a URL in the browser; false when none could be opened. */
  readonly openBrowser: (url: string) => Promise<boolean>;
  /** How long `account login` waits for the browser to come back. */
  readonly loginTimeoutMs: number;
  /** How often `agent run` asks Hephaestus for the task's activity (1 s by default). */
  readonly pollIntervalMs?: number;
}

/** What a command's handler gets: the resolved context and where to write. */
export interface Run {
  readonly deps: Deps;
  readonly context: Context;
  readonly output: Output;
  /** The command's own options, with the global ones. */
  readonly options: Record<string, unknown>;
  /** Access tokens for this run (made when first asked for). */
  credentials(): Credentials;
  /** Polis, at the context's URL. */
  polis(): Polis;
  /** Each service's API, at the context's URL. */
  pistis(): PistisApi;
  agora(): Agora;
  hephaestus(): Hephaestus;
  seshat(): Seshat;
  loculus(): Loculus;
  /** The context's organization as an ID (a slug resolved through Polis), if one is given. */
  organizationId(): Promise<string | undefined>;
  /** The resource the context's organization's token is for (the platform without one). */
  resource(): Promise<string>;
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
    let credentials: Credentials | undefined;
    let polis: Polis | undefined;
    let organizationId: Promise<string | undefined> | undefined;
    const run: Run = {
      deps,
      context,
      output,
      options,
      credentials: () =>
        (credentials ??= new Credentials(
          new Pistis(context.serviceUrl('pistis').value),
          deps.tokenStore,
          deps.env.KERAMOS_API_KEY?.trim() || undefined,
        )),
      polis: () => (polis ??= new HttpPolis(context.serviceUrl('polis').value)),
      pistis: () => new HttpPistisApi(context.serviceUrl('pistis').value),
      agora: () => new HttpAgora(context.serviceUrl('agora').value),
      hephaestus: () =>
        new HttpHephaestus(context.serviceUrl('hephaestus').value),
      seshat: () => new HttpSeshat(context.serviceUrl('seshat').value),
      loculus: () => new HttpLoculus(context.serviceUrl('loculus').value),
      organizationId: () =>
        (organizationId ??= (async () => {
          const reference = context.organization.value;
          if (!reference || isId(reference)) return reference;
          return (await resolveOrganization(run, reference)).organizationId;
        })()),
      resource: async () => resourceFor(await run.organizationId()),
    };
    await handler(run, ...positional);
  };
}
