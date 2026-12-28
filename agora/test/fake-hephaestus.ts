import { ServiceUnavailableException } from '@nestjs/common';

import { AgentVersionChecker, type AgentVersionChoices } from '@agora/agents';
import { AgentVersionChoiceError } from '@agora/agents';

/**
 * Pylon's, Themis's and Hephaestus's checks of a version's choices, as each
 * test sets them up: they know some models, pinnable policy set versions and
 * tool servers, and can be down.
 */
export class FakeHephaestus extends AgentVersionChecker {
  readonly models = new Set(['anthropic/claude']);
  /** Models Pylon's model policy denies (`MODEL_NOT_ALLOWED`). */
  readonly deniedModels = new Set<string>();
  readonly toolServers = new Set<string>();
  /** Sandbox images Hephaestus allows besides its default. */
  readonly sandboxImages = new Set<string>(['node:22-slim']);
  /** Policy set versions Themis would let a version pin. */
  readonly pinnable = new Set<string>();
  down = false;
  readonly checked: { organizationId: string; choices: AgentVersionChoices }[] =
    [];

  assertChoosable(
    organizationId: string,
    choices: AgentVersionChoices,
  ): Promise<void> {
    this.checked.push({ organizationId, choices });
    if (this.down) {
      return Promise.reject(new ServiceUnavailableException('down'));
    }
    const { provider, model } = choices.model;
    if (!choices.routine && !this.models.has(`${provider}/${model}`)) {
      return Promise.reject(
        new AgentVersionChoiceError(
          `Model ${provider}/${model} isn't available.`,
          'MODEL_NOT_AVAILABLE',
        ),
      );
    }
    if (
      choices.policySetVersionId &&
      !this.pinnable.has(choices.policySetVersionId)
    ) {
      return Promise.reject(
        new AgentVersionChoiceError(
          `Policy set version ${choices.policySetVersionId} can't be pinned.`,
          'POLICY_SET_VERSION_NOT_PINNABLE',
        ),
      );
    }
    if (!choices.routine && this.deniedModels.has(`${provider}/${model}`)) {
      return Promise.reject(
        new AgentVersionChoiceError(
          `Policy doesn't allow model ${provider}/${model}.`,
          'MODEL_NOT_ALLOWED',
        ),
      );
    }
    const image = choices.runtime?.sandboxImage;
    if (image && !this.sandboxImages.has(image)) {
      return Promise.reject(
        new AgentVersionChoiceError(
          `Sandbox image ${image} isn't one Hephaestus allows.`,
          'AGENT_RUNTIME_INVALID',
        ),
      );
    }
    const tool = choices.tools.find(
      (entry) => entry.enabled && !this.toolServers.has(entry.name),
    );
    if (tool) {
      return Promise.reject(
        new AgentVersionChoiceError(
          `The organization has no tool server named ${tool.name}.`,
          'TOOL_SERVER_INVALID',
        ),
      );
    }
    return Promise.resolve();
  }
}
