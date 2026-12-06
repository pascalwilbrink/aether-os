import type { ApiTypes } from '@agora/core';

/**
 * What an agent version chooses elsewhere: its model (Pylon's), tools
 * (Hephaestus's) and policy pin (Themis's).
 */
export type AgentVersionChoices = Pick<
  ApiTypes.CreateAgentVersionRequest,
  'model' | 'tools' | 'policySetVersionId'
> & {
  /** The agent the version is for (model policy sees it). */
  agentId?: string;
};

/**
 * Whether a version's model, tools and policy pin can be chosen in an
 * organization. Pylon owns the model catalogue, Hephaestus the tool servers
 * and Themis the policy sets, so they decide (`HttpAgentVersionChecker`);
 * tests use a fake. Its skills are
 * Agora's own (`SkillsService.assertChoosable`). Throws `AgentVersionChoiceError` with their code when one refuses,
 * and `ServiceUnavailableException` when one can't be asked.
 */
export abstract class AgentVersionChecker {
  abstract assertChoosable(
    organizationId: string,
    choices: AgentVersionChoices,
  ): Promise<void>;
}
