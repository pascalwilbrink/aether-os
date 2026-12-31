import { Command } from 'commander';
import { CommandFailedError, UsageError } from '../errors.js';
import { checkHealth, downChecks, type ServiceHealth } from '../health.js';
import { table } from '../output.js';
import { findService, SERVICES, type ServiceInfo } from '../services.js';
import { action, type Deps, type Run } from './run.js';

/** Where a service's URL comes from: the profile's override, its domain, or local development. */
function origin(run: Run, service: ServiceInfo): string {
  const { profile } = run.context;
  if (profile.services?.[service.name as keyof typeof profile.services]?.url)
    return 'override';
  return profile.domain ? 'domain' : 'local';
}

async function list(run: Run): Promise<void> {
  const items = SERVICES.map((service) => ({
    name: service.name,
    host: service.host,
    url: run.context.serviceUrl(service.name).value,
    from: origin(run, service),
  }));
  run.output.result({ items, nextCursor: null }, () =>
    [
      `Profile ${run.context.profileName.value}${run.context.profile.domain ? `, domain ${run.context.profile.domain}` : ', local development'}:`,
      table(
        ['SERVICE', 'URL', 'FROM'],
        items.map((s) => [s.name, s.url, s.from]),
      ).replace(/\n$/, ''),
    ].join('\n'),
  );
}

/** One line's last column: what's wrong, briefly. */
function detail(health: ServiceHealth): string {
  if (!('report' in health)) return health.error;
  const down = downChecks(health.report);
  const parts = down.map(
    (check) =>
      `${check.name}${check.required ? '' : ' (optional)'}${check.error ? `: ${check.error}` : ''}`,
  );
  if (health.report.shuttingDown) parts.unshift('shutting down');
  return parts.join('; ');
}

const HEALTHY = new Set(['ok', 'degraded']);

async function status(run: Run, given?: string | string[]): Promise<void> {
  const { output, options } = run;
  // Commander passes a variadic argument as one array.
  const names = [given ?? []].flat();
  const unknown = names.filter((name) => !findService(name));
  if (unknown.length) {
    throw new UsageError(
      `Keramos doesn't know ${unknown.map((n) => `"${n}"`).join(', ')}.`,
      '`keramos services list` names the services.',
    );
  }
  const seconds = Number(options.timeout ?? 5);
  if (!Number.isFinite(seconds) || seconds <= 0)
    throw new UsageError('`--timeout` takes a number of seconds above 0.');
  const services = names.length
    ? SERVICES.filter((s) => names.includes(s.name))
    : SERVICES;
  const items = await Promise.all(
    services.map(async (service) => {
      const url = run.context.serviceUrl(service.name).value;
      return {
        service: service.name,
        url,
        ...(await checkHealth(url, seconds * 1000)),
      };
    }),
  );
  output.result({ items, nextCursor: null }, () =>
    table(
      ['SERVICE', 'STATUS', 'TIME', 'DOWN'],
      items.map((item) => [
        item.service,
        item.status,
        `${item.latencyMs} ms`,
        detail(item),
      ]),
    ).replace(/\n$/, ''),
  );
  const failing = items.filter((item) => !HEALTHY.has(item.status));
  if (failing.length) {
    throw new CommandFailedError(
      `${failing.length} of ${items.length} ${items.length === 1 ? 'service is' : 'services are'} not up: ${failing.map((f) => `${f.service} (${f.status})`).join(', ')}.`,
      '`keramos services status <service>` again once it is back; its own logs say more.',
    );
  }
}

/** The platform's services: where they are and how they're doing (CLAUDE.md, Command structure). */
export function servicesCommand(deps: Deps): Command {
  const services = new Command('services').description(
    "The platform's services",
  );

  services
    .command('list')
    .description(
      'The services and their addresses in the current profile (local: calls nothing)',
    )
    .addHelpText(
      'after',
      "\nEach service is at https://<host>.<domain> (the profile's domain), or its own\nservices.<service>.url, or on localhost for local development.\n\nExample:\n  keramos --profile staging services list",
    )
    .action(action(deps, list));

  services
    .command('status')
    .description(
      "Each service's health and what it reports down (remote: /health, no sign-in)",
    )
    .argument('[service...]', 'only these services; all by default')
    .option('--timeout <seconds>', 'how long to wait for each service', '5')
    .addHelpText(
      'after',
      '\nExits 1 when any service is down, unreachable or answers without a health report;\na degraded service (an optional dependency down) still counts as up.\n\nExamples:\n  keramos services status\n  keramos services status polis hephaestus --timeout 2',
    )
    .action(action(deps, status));

  return services;
}
