/**
 * The services Keramos calls, where each is in local development (root
 * CLAUDE.md, Local development) and its host in a deployment. A deployment
 * routes one host per service (Faber's descriptors' `route.host`): the
 * service's name, except Pistis's `auth`.
 */
export interface ServiceInfo {
  readonly name: string;
  /** Its `PORT` locally. */
  readonly port: number;
  /** Its host under the platform's domain. */
  readonly host: string;
}

const service = (name: string, port: number, host = name): ServiceInfo => ({
  name,
  port,
  host,
});

export const SERVICES: readonly ServiceInfo[] = [
  service('polis', 3001),
  service('hephaestus', 3002),
  service('pistis', 3003, 'auth'),
  service('proxenos', 3004),
  service('kairos', 3005),
  service('kerykes', 3006),
  service('loculus', 3007),
  service('agora', 3008),
  service('seshat', 3009),
  service('pylon', 3011),
  service('ergon', 3013),
  service('episteme', 3014),
  service('initium', 3015),
  service('themis', 3016),
  service('kriterion', 3018),
  service('mnemon', 3019),
  service('archeion', 3020),
  service('synaxis', 3021),
];

export function findService(name: string): ServiceInfo | undefined {
  return SERVICES.find((entry) => entry.name === name);
}
