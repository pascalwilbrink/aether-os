/**
 * The shared catalog's scope (`../../docs/archeion.md`, The shared
 * catalog): its templates and starter kits are kept in the same tables as
 * an organization's, under this organization ID, which no organization has
 * (Polis's are UUIDv7) and no token carries. The API shows it as a null
 * `organizationId`.
 */
export const SHARED_CATALOG = '00000000-0000-0000-0000-000000000000';

export function isShared(organizationId: string): boolean {
  return organizationId === SHARED_CATALOG;
}
