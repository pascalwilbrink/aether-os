import {
  createZodDto,
  zAuditEntry,
  zAuditEntryPage,
  zGetAuditEntryPath,
  zListAuditEntriesPath,
  zListAuditEntriesQuery,
} from '@mnemon/core';

export class OrganizationParams extends createZodDto(zListAuditEntriesPath) {}
export class EntryParams extends createZodDto(zGetAuditEntryPath) {}
export class ListAuditEntriesQuery extends createZodDto(
  zListAuditEntriesQuery,
) {}

export class AuditEntryResponse extends createZodDto(zAuditEntry) {}
export class AuditEntryPage extends createZodDto(zAuditEntryPage) {}
