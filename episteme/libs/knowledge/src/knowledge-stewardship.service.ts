import { Injectable } from '@nestjs/common';

import { ValidationProblemException, type ApiTypes } from '@episteme/core';
import { PersonDirectory } from '@episteme/persons';
import { TenancyService } from '@episteme/tenancy';

import {
  hasOwner,
  normalizeAccess,
  normalizeScopes,
  normalizeStewards,
  type ResourceAccess,
  type Scope,
  type Steward,
} from './domain/index.js';
import { ownerRequired, unknownPersons } from './knowledge.errors.js';
import { KnowledgeReviewRulesService } from './knowledge-review-rules.service.js';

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
    private readonly reviewRules: KnowledgeReviewRulesService,
  ) {}

  /** `AGENTS_MAY_NOT_DRAFT` when an agent drafts a type its review rules keep to people. */
  assertMayDraft(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
  ): Promise<void> {
    return this.reviewRules.assertMayDraft(organizationId, knowledgeType);
  }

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

  /**
   * An access list normalized; persons, teams and departments it adds to
   * `kept` must be active ones of the organization (`UNKNOWN_PERSON`, or a
   * 400 naming the group). Service accounts are Pistis's, taken as given.
   */
  async checkAccess(
    organizationId: string,
    access: Partial<ResourceAccess> & Pick<ResourceAccess, 'mode'>,
    kept?: ResourceAccess,
  ): Promise<ResourceAccess> {
    const normalized = normalizeAccess(access);
    const isNew = (list: readonly string[] | undefined, id: string) =>
      !list?.includes(id);
    const persons = normalized.persons.filter((id) => isNew(kept?.persons, id));
    const unknown = await this.persons.unknown(organizationId, persons);
    if (unknown.length > 0) throw unknownPersons(unknown);
    const groups = [
      ...normalized.teams
        .filter((id) => isNew(kept?.teams, id))
        .map((id) => ({ type: 'team' as const, id })),
      ...normalized.departments
        .filter((id) => isNew(kept?.departments, id))
        .map((id) => ({ type: 'department' as const, id })),
    ];
    const missing = await this.tenancy.unknownScopes(organizationId, groups);
    if (missing.length > 0) {
      throw new ValidationProblemException(
        missing.map((index) => {
          const group = groups[index];
          const list = group.type === 'team' ? 'teams' : 'departments';
          return {
            pointer: `/${list}/${normalized[list].indexOf(group.id)}`,
            parameter: null,
            code: 'INVALID' as const,
            detail: `Not an active ${group.type} of the organization.`,
          };
        }),
      );
    }
    return normalized;
  }
}
