/**
 * Kairos, as Initium uses it: the automation a new project starts with, made
 * with the person's own token (Kairos checks `automation:manage`, and gives
 * it a service account of its own with the same token). An interface, so
 * tests use a fake.
 */
export abstract class KairosGateway {
  /**
   * An agent made responsible for work in the project starts on it, and what
   * it produces waits for a person's approval.
   */
  abstract createWorkAutomation(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<void>;
}
