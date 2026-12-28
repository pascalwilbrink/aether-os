import { Injectable } from '@nestjs/common';

import { AgentsService } from '@agora/agents';
import { SkillsService } from '@agora/skills';
import { TenancyService } from '@agora/tenancy';

import type { CheckSubject } from './candidate-checks.js';
import { SkillCandidateInvalidError } from './candidates.errors.js';

/** What a candidate is about, as a proposal or revision names it. */
export interface Subject extends CheckSubject {
  skillId: string | null;
  baseVersion: number | null;
}

/**
 * The skill and agent a proposal or revision names: the organization must
 * accept writes (Polis), the agent be active with a published version
 * (`SKILL_CANDIDATE_INVALID`); an unknown skill or agent is a 404. Whether
 * the skill is archived or a new one's name taken is a check, recorded on
 * the revision.
 */
@Injectable()
export class CandidateSubjects {
  constructor(
    private readonly tenancy: TenancyService,
    private readonly skills: SkillsService,
    private readonly agents: AgentsService,
  ) {}

  async resolve(
    organizationId: string,
    named: { skillId?: string | null; name?: string; agentId: string },
  ): Promise<Subject> {
    await this.tenancy.assertOrganizationAcceptsWrites(organizationId);
    if (Boolean(named.skillId) === Boolean(named.name)) {
      throw new SkillCandidateInvalidError(
        'Name exactly one of skillId (its next version) and name (a new skill).',
      );
    }
    await this.agents.findById(organizationId, named.agentId);
    const [agent] = await this.agents.statesOf(organizationId, [named.agentId]);
    if (agent.status !== 'active' || !agent.latestVersionId) {
      throw new SkillCandidateInvalidError(
        `Agent ${agent.name} must be active and published to try a skill on.`,
      );
    }
    const { skill, nameTaken } = await this.skills.candidateSubject(
      organizationId,
      { skillId: named.skillId ?? undefined, name: named.name },
    );
    return {
      skillId: skill?.id ?? null,
      name: skill?.name ?? named.name!,
      baseVersion: skill?.latestVersion ?? null,
      nameTaken,
      skillArchived: skill?.status === 'archived',
    };
  }
}
