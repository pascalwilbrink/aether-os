import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import {
  EpistemeEvents,
  Transactional,
  zKnowledgeType,
  type ApiTypes,
} from '@episteme/core';

import type { Actor } from './entities/index.js';
import { KnowledgeReviewRulesEntity } from './entities/index.js';
import { assertMatches, KnowledgeAccess } from './knowledge-access.service.js';
import { agentsMayNotDraft } from './knowledge.errors.js';

const ORGANIZATION = { projectId: null, departmentId: null };

/** How a type is reviewed when its organization set nothing: today's single approval. */
export const DEFAULT_REVIEW_RULES: ReviewRules = {
  approvalsRequired: 1,
  authorMayApprove: true,
  agentsMayDraft: true,
};

export interface ReviewRules {
  approvalsRequired: number;
  authorMayApprove: boolean;
  agentsMayDraft: boolean;
}

/**
 * Each knowledge type's review rules in an organization (episteme/CLAUDE.md,
 * Review and approval): how many approvals from different persons a
 * version needs (0 to 3), whether its author may give one, whether agents
 * may draft it. Read by anyone in the organization, set with
 * `org:knowledge:govern`, every change published.
 */
@Injectable()
export class KnowledgeReviewRulesService {
  constructor(
    @InjectRepository(KnowledgeReviewRulesEntity)
    private readonly rules: Repository<KnowledgeReviewRulesEntity>,
    private readonly events: EpistemeEvents,
    private readonly access: KnowledgeAccess,
  ) {}

  /** The rules that apply to the type: the organization's, or the defaults. */
  async rulesFor(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
  ): Promise<ReviewRules> {
    const found = await this.rules.findOneBy({ organizationId, knowledgeType });
    return found ? pick(found) : DEFAULT_REVIEW_RULES;
  }

  /** 403 `AGENTS_MAY_NOT_DRAFT` when the caller is an agent and the type keeps drafting to people. */
  async assertMayDraft(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
  ): Promise<void> {
    if (!isAgent(this.access.actor())) return;
    const rules = await this.rulesFor(organizationId, knowledgeType);
    if (!rules.agentsMayDraft) throw agentsMayNotDraft(knowledgeType);
  }

  async list(
    organizationId: string,
  ): Promise<ApiTypes.KnowledgeReviewRulesList> {
    this.access.assertCan(ORGANIZATION, 'read');
    const set = new Map(
      (await this.rules.findBy({ organizationId })).map((rules) => [
        rules.knowledgeType,
        rules,
      ]),
    );
    return {
      items: zKnowledgeType.options.map((knowledgeType) => {
        const found = set.get(knowledgeType);
        return found
          ? toResponse(found)
          : {
              knowledgeType,
              ...DEFAULT_REVIEW_RULES,
              isDefault: true,
              updatedBy: null,
              updatedAt: null,
              version: 0,
            };
      }),
    };
  }

  @Transactional()
  async set(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
    request: ApiTypes.KnowledgeReviewRulesRequest,
    ifMatch: string | undefined,
  ): Promise<ApiTypes.KnowledgeReviewRules> {
    this.assertGovern();
    const found = await this.rules.findOne({
      where: { organizationId, knowledgeType },
      lock: { mode: 'pessimistic_write' },
    });
    if (ifMatch !== undefined)
      assertMatches(ifMatch, found?.version ?? 0, 'Review rules');
    const next = pick(request);
    if (found && sameRules(pick(found), next)) return toResponse(found);
    const entity: KnowledgeReviewRulesEntity = {
      id: found?.id ?? uuidv7(),
      organizationId,
      knowledgeType,
      ...next,
      updatedBy: this.access.actor(),
      updatedAt: new Date(),
      version: (found?.version ?? 0) + 1,
    };
    await this.rules.save(entity);
    await this.emit(entity, false);
    return toResponse(entity);
  }

  @Transactional()
  async reset(
    organizationId: string,
    knowledgeType: ApiTypes.KnowledgeType,
  ): Promise<void> {
    this.assertGovern();
    const found = await this.rules.findOne({
      where: { organizationId, knowledgeType },
      lock: { mode: 'pessimistic_write' },
    });
    if (!found) return;
    await this.rules.delete({ id: found.id });
    Object.assign(found, DEFAULT_REVIEW_RULES, { version: found.version + 1 });
    await this.emit(found, true);
  }

  private assertGovern(): void {
    this.access.assertCan(ORGANIZATION, 'govern');
    if (this.access.actor().subType !== 'user') {
      throw new ForbiddenException('Only people set review rules');
    }
  }

  private emit(entity: KnowledgeReviewRulesEntity, isDefault: boolean) {
    return this.events.emit({
      eventType: 'knowledge-review-rules.updated',
      aggregateId: entity.id,
      aggregateVersion: entity.version,
      organizationId: entity.organizationId,
      projectId: null,
      payload: {
        knowledgeType: entity.knowledgeType,
        ...pick(entity),
        isDefault,
      },
    });
  }
}

/** Whether the caller is an agent (a task's or session's token names one). */
export function isAgent(actor: Actor): boolean {
  return actor.agentId !== undefined && actor.agentId !== null;
}

function pick(rules: ReviewRules): ReviewRules {
  return {
    approvalsRequired: rules.approvalsRequired,
    authorMayApprove: rules.authorMayApprove,
    agentsMayDraft: rules.agentsMayDraft,
  };
}

function sameRules(a: ReviewRules, b: ReviewRules): boolean {
  return (
    a.approvalsRequired === b.approvalsRequired &&
    a.authorMayApprove === b.authorMayApprove &&
    a.agentsMayDraft === b.agentsMayDraft
  );
}

function toResponse(
  entity: KnowledgeReviewRulesEntity,
): ApiTypes.KnowledgeReviewRules {
  return {
    knowledgeType: entity.knowledgeType,
    ...pick(entity),
    isDefault: false,
    updatedBy: entity.updatedBy,
    updatedAt: entity.updatedAt.toISOString(),
    version: entity.version,
  };
}
