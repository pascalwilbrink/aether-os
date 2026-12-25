import { Injectable } from '@nestjs/common';

import { ValidationProblemException } from '@episteme/core';
import { PersonDirectory } from '@episteme/persons';
import { TenancyService } from '@episteme/tenancy';

import {
  hasOwner,
  normalizeScopes,
  normalizeStewards,
  type Scope,
  type Steward,
} from './domain/index.js';
import { ownerRequired, unknownPersons } from './knowledge.errors.js';

/**
 * Checks on where a resource applies and who is accountable for it:
 * scopes are active departments, teams or projects of the organization
 * (Polis), stewards active persons of it with at least one owner.
 */
@Injectable()
export class KnowledgeStewardship {
  constructor(
    private readonly tenancy: TenancyService,
    private readonly persons: PersonDirectory,
  ) {}

  /** Scopes normalized; the ones `check` selects must be active in Polis (400 naming them). */
  async checkScopes(
    organizationId: string,
    scopes: readonly Scope[],
    check: (scope: Scope) => boolean = () => true,
  ): Promise<Scope[]> {
    const normalized = normalizeScopes(scopes);
    const toCheck = normalized.filter(check);
    const unknown = await this.tenancy.unknownScopes(organizationId, toCheck);
    if (unknown.length > 0) {
      throw new ValidationProblemException(
        unknown.map((index) => ({
          pointer: `/scopes/${normalized.indexOf(toCheck[index])}`,
          parameter: null,
          code: 'INVALID' as const,
          detail: `Not an active ${toCheck[index].type} of the organization.`,
        })),
      );
    }
    return normalized;
  }

  /** Stewards normalized, with an owner, all active persons of the organization. */
  async checkStewards(
    organizationId: string,
    stewards: readonly Steward[],
  ): Promise<Steward[]> {
    const normalized = normalizeStewards(stewards);
    if (!hasOwner(normalized)) throw ownerRequired();
    const unknown = await this.persons.unknown(
      organizationId,
      normalized.map((steward) => steward.personId),
    );
    if (unknown.length > 0) throw unknownPersons(unknown);
    return normalized;
  }
}
