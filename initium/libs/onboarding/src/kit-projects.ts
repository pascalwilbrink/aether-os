import type { Principal } from '@initium/core';

/** What a project made from a starter kit needs (the onboarding's project step). */
export interface KitProjectRequest {
  versionId: string;
  parameters: Record<string, unknown>;
  /** The agent the plan makes for the kit's setup task, when it names none. */
  setupAgent: KitSetupAgent | null;
  /** The repository the project gets: one of the organization's, or a new one. */
  repositoryId: string | null;
  newRepository: {
    installationId: string;
    name: string;
    description?: string;
    private?: boolean;
  } | null;
  project: {
    name: string;
    slug: string;
    description: string;
    departmentId: string | null;
  };
}

/** The setup agent's model (and sandbox image) on Archeion's `setup-agent` template. */
export interface KitSetupAgent {
  modelProvider: string;
  model: string;
  sandboxImage?: string;
}

/** The project it made, and how. */
export interface KitProject {
  projectId: string;
  planId: string;
  planApplicationId: string;
  /** The service account its setup task runs as, and the task; null without one. */
  serviceAccountId: string | null;
  setupTaskId: string | null;
  /** The repository linked to the project; null without one. */
  repositoryId: string | null;
  /** Whether the kit made a Kairos automation (then the onboarding makes none). */
  makesAutomation: boolean;
}

/**
 * A project made from a starter kit: Archeion's provisioning plan, applied
 * as a plan application with the person's token (`@initium/applications`
 * provides it, so the onboarding doesn't depend on plan applications). The
 * same `idempotencyKey` gives the same plan, and its application resumes
 * where it stopped. A step that stops is thrown as its refusal.
 */
export abstract class KitProjects {
  abstract make(
    organizationId: string,
    caller: { principal: Principal; token: string },
    request: KitProjectRequest,
    idempotencyKey: string,
  ): Promise<KitProject>;
}
