import type { ArcheionApi } from '@initium/core';

export type ProvisioningPlan = ArcheionApi.ProvisioningPlanResponse;

/**
 * Resources made in versions, like agents: the resource, a draft version,
 * then publishing it. Councils (Agora), workflows (Kairos, in a project) and
 * policy sets (Themis; a `project` set in a project).
 */
export type VersionedKind = 'council' | 'workflow' | 'policy-set';

/**
 * The services a provisioning plan is applied through, every call with the
 * person's own token (each checks its own permissions): Archeion (the
 * plan), Agora (agents and their first versions, skills, councils),
 * Hephaestus (the setup task, task templates), Ergon (work templates),
 * Kairos (automations, workflows), Themis (policy sets), Episteme (knowledge
 * resources), Proxenos (the repository link) and Polis (the setup task's
 * service account's project role; departments, teams and projects go
 * through `PolisGateway`). Refusals are problems with the owner's status and code
 * (`upstreamCall`). An interface, so tests use a fake.
 */
export abstract class PlanGateway {
  /** The plan (404 when it isn't the organization's). */
  abstract plan(
    token: string,
    organizationId: string,
    planId: string,
  ): Promise<ProvisioningPlan>;

  abstract createAgent(
    token: string,
    organizationId: string,
    body: { name: string; description: string },
  ): Promise<string>;

  /**
   * The skill's ID, with its first version (`1`). Skill names are unique in
   * an organization: one with the name that `principal` made is taken over
   * (an earlier attempt whose answer was lost); another's is refused
   * (`SKILL_ALREADY_EXISTS`).
   */
  abstract createSkill(
    token: string,
    principal: string,
    organizationId: string,
    body: { name: string; files: { path: string; content: string }[] },
  ): Promise<string>;

  /**
   * A provisioning plan made by Archeion (the onboarding's project from a
   * kit); the same `idempotencyKey` returns the plan it made.
   */
  abstract createPlan(
    token: string,
    organizationId: string,
    body: ArcheionApi.CreateProvisioningPlanRequest,
    idempotencyKey: string,
  ): Promise<ProvisioningPlan>;

  /** A draft version of the agent; its ID. */
  abstract createAgentVersion(
    token: string,
    organizationId: string,
    agentId: string,
    body: Record<string, unknown>,
  ): Promise<string>;

  /** Publishing a published version again changes nothing. */
  abstract publishAgentVersion(
    token: string,
    organizationId: string,
    agentId: string,
    versionId: string,
  ): Promise<void>;

  /** The task's ID; the same `idempotencyKey` returns the task it made. */
  abstract createTask(
    token: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<string>;

  /**
   * Proxenos's ID of a repository it created on GitHub in the
   * installation's organization; the same `idempotencyKey` returns the one
   * it made before.
   */
  abstract createRepository(
    token: string,
    organizationId: string,
    installationId: string,
    repository: { name: string; description?: string; private?: boolean },
    idempotencyKey: string,
  ): Promise<string>;

  /** The link's ID: a repository linked to the project already is taken over. */
  abstract linkRepository(
    token: string,
    organizationId: string,
    projectId: string,
    repositoryId: string,
  ): Promise<string>;

  /**
   * The membership's ID: the service account gets `role` in the project; a
   * role it has already is taken over (whatever it is).
   */
  abstract grantProjectRole(
    token: string,
    organizationId: string,
    projectId: string,
    serviceAccountId: string,
    role: string,
  ): Promise<string>;

  /**
   * The automation's ID, in the project (Kairos has no idempotency key):
   * one with the same name that `principal` made there is taken over, so a
   * step whose answer was lost doesn't make a second.
   */
  abstract createAutomation(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string>;

  /**
   * The task template's ID, in the project, with its first version
   * (Hephaestus has no idempotency key for them): one with the same name
   * that `principal` made there is taken over.
   */
  abstract createTaskTemplate(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string>;

  /**
   * The work template's ID, in the project. Ergon uses a name once per
   * project (`WORK_TEMPLATE_EXISTS`): one with the name that `principal`
   * made there is taken over; another's is refused.
   */
  abstract createWorkTemplate(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string>;

  /**
   * The ID of a service account a setup task runs as, a `member` of the
   * organization (Pistis's account, Polis's membership). An active one with
   * that name that `principal` made is taken over, and so is a membership it
   * has already, so a retry doesn't make a second.
   */
  abstract setupAccount(
    token: string,
    principal: string,
    organizationId: string,
    account: { name: string; description: string },
  ): Promise<string>;

  /**
   * A council, workflow or policy set, without a version yet; its ID. None
   * of them has an idempotency key: an active one `principal` made with the
   * same key (a council's) or name (in the project, for a workflow or a
   * project's policy set) is taken over, so a step whose answer was lost
   * doesn't make a second.
   */
  abstract createVersioned(
    token: string,
    principal: string,
    organizationId: string,
    kind: VersionedKind,
    projectId: string | null,
    body: Record<string, unknown>,
  ): Promise<string>;

  /** A draft version of it; its ID. */
  abstract createVersionOf(
    token: string,
    organizationId: string,
    kind: VersionedKind,
    projectId: string | null,
    resourceId: string,
    body: Record<string, unknown>,
  ): Promise<string>;

  /**
   * Publishing it (a policy set's is checked by OPA first); publishing a
   * published version again changes nothing.
   */
  abstract publishVersionOf(
    token: string,
    organizationId: string,
    kind: VersionedKind,
    projectId: string | null,
    resourceId: string,
    versionId: string,
  ): Promise<void>;

  /** The Polis person linked to the Pistis user, or null. */
  abstract personOf(
    token: string,
    organizationId: string,
    userId: string,
  ): Promise<string | null>;

  /**
   * A knowledge resource of the project in Episteme, its first version a
   * draft; its ID. Episteme has no idempotency key: one `principal` made in
   * the project with the same title is taken over.
   */
  abstract createKnowledgeResource(
    token: string,
    principal: string,
    organizationId: string,
    projectId: string,
    body: Record<string, unknown>,
  ): Promise<string>;
}
