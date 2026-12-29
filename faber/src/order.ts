import type { Descriptor } from './descriptor.js';

export class DeploymentOrderError extends Error {}

/**
 * The order to deploy services in (CLAUDE.md, The generated programs): each
 * after the services it calls, ties by name. Calls to services without a
 * descriptor are ignored here (`faber check` reports them), and so are
 * calls to apps: an app's URL is its public address, a link that's known
 * before it runs (Proxenos and Iris link to each other); and calls to a
 * Python app, a worker asked for work at run time (Synaxis and Echo call
 * each other). A cycle is an
 * error naming it.
 */
export function deploymentOrder(descriptors: readonly Descriptor[]): string[] {
  // Calls to apps are links; calls to a Python app (Echo) are work asked of
  // a worker at run time, which its callers do without (Synaxis's rooms
  // have no transcript), so neither orders a deployment.
  const apps = new Set(
    descriptors.filter((d) => d.kind !== 'nest-service').map((d) => d.service),
  );
  const calls = new Map(
    descriptors.map((descriptor) => [
      descriptor.service,
      descriptor.calls.filter((called) => !apps.has(called)),
    ]),
  );
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (service: string, path: string[]) => {
    if (state.get(service) === 'done') {
      return;
    }
    if (state.get(service) === 'visiting') {
      const cycle = [...path.slice(path.indexOf(service)), service];
      throw new DeploymentOrderError(
        `The services call each other in a cycle: ${cycle.join(' → ')}`,
      );
    }
    state.set(service, 'visiting');
    for (const called of [...(calls.get(service) ?? [])].sort()) {
      if (calls.has(called)) {
        visit(called, [...path, service]);
      }
    }
    state.set(service, 'done');
    order.push(service);
  };
  for (const service of [...calls.keys()].sort()) {
    visit(service, []);
  }
  return order;
}
