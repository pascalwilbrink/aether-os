import type { ApiTypes } from '@mnemon/core';

export type AuditServiceName = ApiTypes.AuditService;
export type AuditActorType = ApiTypes.AuditActor['type'];

/**
 * The services whose events Mnemon records (`../../../docs/audit.md`,
 * What's recorded). A new service publishing events is added here and to
 * `../../../contracts/mnemon.openapi.yaml`.
 */
export const AUDITED_SERVICES = [
  'agora',
  'archeion',
  'episteme',
  'ergon',
  'hephaestus',
  'initium',
  'kairos',
  'kriterion',
  'pistis',
  'polis',
  'proxenos',
  'pylon',
  'seshat',
  'synaxis',
  'themis',
] as const satisfies readonly AuditServiceName[];

/**
 * The routing keys bound for each audited service: every event (`'#'`),
 * except Pistis's organization events alone. Its user events are
 * platform-wide and carry names and email addresses, so they're never bound
 * (`../../../contracts/pistis.asyncapi.yaml`).
 */
export function auditedRoutingKeys(service: AuditServiceName): string[] {
  return service === 'pistis'
    ? ['service-account.*', 'api-key.*', 'sign-in.*']
    : ['#'];
}

export function isAuditedService(source: string): source is AuditServiceName {
  return (AUDITED_SERVICES as readonly string[]).includes(source);
}
