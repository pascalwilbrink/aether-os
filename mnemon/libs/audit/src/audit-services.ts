import type { ApiTypes } from '@mnemon/core';

export type AuditServiceName = ApiTypes.AuditService;
export type AuditActorType = ApiTypes.AuditActor['type'];

/**
 * The services whose events Mnemon records: every producer but Pistis,
 * whose user events are platform-wide and carry personal data
 * (`../../../docs/audit.md`, What's recorded). A new service publishing
 * events is added here and to `../../../contracts/mnemon.openapi.yaml`.
 */
export const AUDITED_SERVICES = [
  'agora',
  'episteme',
  'ergon',
  'hephaestus',
  'initium',
  'kairos',
  'kriterion',
  'polis',
  'proxenos',
  'pylon',
  'seshat',
  'themis',
] as const satisfies readonly AuditServiceName[];

export function isAuditedService(source: string): source is AuditServiceName {
  return (AUDITED_SERVICES as readonly string[]).includes(source);
}
