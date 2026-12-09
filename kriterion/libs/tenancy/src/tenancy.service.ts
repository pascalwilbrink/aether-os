import { Injectable, NotFoundException } from '@nestjs/common';

import { PolisClient } from './polis-client.js';
import { OrganizationSuspendedError } from './tenancy.errors.js';

/**
 * Organizations belong to Polis: Kriterion asks it, with its own token,
 * before an evaluator changes (no copy of their state; evaluators change
 * rarely). Reads and judgements aren't checked: a suspended organization's
 * evaluators stay readable, and a task token is only issued for a task that
 * may run.
 */
@Injectable()
export class TenancyService {
  constructor(private readonly polis: PolisClient) {}

  /** 404 for an organization Polis doesn't know, `ORGANIZATION_SUSPENDED`. */
  async assertOrganizationAcceptsWrites(organizationId: string): Promise<void> {
    const organization = await this.polis.getOrganization(organizationId);
    if (!organization) {
      throw new NotFoundException(`Organization ${organizationId} not found`);
    }
    if (organization.status === 'suspended') {
      throw new OrganizationSuspendedError(organizationId);
    }
  }
}
