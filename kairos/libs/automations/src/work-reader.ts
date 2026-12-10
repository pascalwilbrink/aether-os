import { Injectable, Logger } from '@nestjs/common';

import { AutomationAccessDeniedError, AutomationTokens } from '@kairos/tenancy';

import type { AutomationEntity } from './automation.entity.js';
import { ErgonClient, type WorkItem } from './ergon-client.js';

/**
 * Reads a work item from Ergon as an automation sees it
 * (docs/automations.md, Work assigned to agents): with a token acting for
 * the automation's service account (docs/identity.md, Delegation).
 */
@Injectable()
export class WorkReader {
  private readonly logger = new Logger(WorkReader.name);

  constructor(
    private readonly ergon: ErgonClient,
    private readonly tokens: AutomationTokens,
  ) {}

  /**
   * The work item (null when Ergon has none), or the reason the
   * automation's account may not read it. Ergon or Pistis not answering
   * throws, so the event is retried.
   */
  async read(
    automation: AutomationEntity,
    workItemId: string,
  ): Promise<{
    workItem: WorkItem | null;
    denied: { code: string; message: string } | null;
  }> {
    const tokens = this.tokens.for({
      organizationId: automation.organizationId,
      projectId: automation.projectId,
      automationId: automation.id,
      serviceAccountId: automation.action.serviceAccountId,
    });
    try {
      return {
        workItem: await this.ergon.getWorkItem(
          automation.organizationId,
          workItemId,
          tokens,
        ),
        denied: null,
      };
    } catch (error) {
      if (!(error instanceof AutomationAccessDeniedError)) throw error;
      this.logger.warn(
        `Automation ${automation.id} may not read work item ${workItemId}: ${error.reason}`,
      );
      return {
        workItem: null,
        denied: { code: 'AUTOMATION_ACCESS_DENIED', message: error.reason },
      };
    }
  }
}
