import type { ApiTypes } from '@agora/core';

/**
 * What an agent version chooses elsewhere: its model (Pylon's), tools and
 * sandbox (Hephaestus's) and policy pin (Themis's).
 */
export type AgentVersionChoices = Pick<
  ApiTypes.CreateAgentVersionRequest,
  'model' | 'tools' | 'policySetVersionId'
> &
  Partial<Pick<ApiTypes.CreateAgentVersionRequest, 'runtime'>> & {
    /** The agent the version is for (model policy sees it). */
    agentId?: string;
    /**
     * A routine version (../../docs/routines.md): its model isn't used, so
     * only its pin and its checks' sandbox are asked about.
     */
    routine?: boolean;
  };

/**
 * Whether a version's model, tools and policy pin can be chosen in an
 * organization. Pylon owns the model catalogue, Hephaestus the tool servers
 * and the sandboxes (the runtime's image and sizes), and Themis the policy sets, so they decide (`HttpAgentVersionChecker`);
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
