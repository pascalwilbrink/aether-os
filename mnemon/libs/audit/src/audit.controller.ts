import { Controller, Get, Param, Query } from '@nestjs/common';

import { mapPage, RequirePermission, ZodSerializerDto } from '@mnemon/core';

import { AuditMapper } from './audit.mapper.js';
import { AuditService } from './audit.service.js';
import {
  AuditEntryPage,
  AuditEntryResponse,
  EntryParams,
  ListAuditEntriesQuery,
  OrganizationParams,
} from './dto/audit.dto.js';

/** The organization's audit log: read only, for owners and admins. */
@Controller('organizations/:organizationId/audit-entries')
@RequirePermission('org:audit:read')
export class AuditController {
  constructor(
    private readonly audit: AuditService,
    private readonly mapper: AuditMapper,
  ) {}

  @Get()
  @ZodSerializerDto(AuditEntryPage)
  async list(
    @Param() { organizationId }: OrganizationParams,
    @Query() query: ListAuditEntriesQuery,
  ) {
    const { limit, cursor, from, to, ...filters } = query;
    const page = await this.audit.list(
      organizationId,
      {
        ...filters,
        from: from ? new Date(from) : undefined,
        to: to ? new Date(to) : undefined,
      },
      { limit, cursor },
    );
    return mapPage(page, (entry) => this.mapper.toResponse(entry));
  }

  @Get(':entryId')
  @ZodSerializerDto(AuditEntryResponse)
  async get(@Param() { organizationId, entryId }: EntryParams) {
    return this.mapper.toResponse(
      await this.audit.get(organizationId, entryId),
    );
  }
}
