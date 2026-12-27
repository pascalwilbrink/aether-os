import { createHash } from 'node:crypto';

import { ForbiddenException, Injectable, Logger } from '@nestjs/common';

import {
  mapPage,
  ProblemException,
  ValidationProblemException,
  type ApiTypes,
  type Page,
  type Principal,
} from '@initium/core';

import {
  assertDepartmentKeys,
  assertMayAbandon,
  assertOpen,
  canonicalJson,
  complete,
  departmentIds,
  invitationsPlan,
  keepsCreated,
  mayRun,
  OnboardingRuleError,
  PlanError,
  sameKit,
  samePlan,
  skip,
  STEPS,
  structurePlan,
  withCreated,
  type InvitationItem,
  type OnboardingSteps,
  type SkippableStep,
  type Step,
} from './domain/index.js';
import { KitProjects } from './kit-projects.js';
import { OnboardingError } from './onboarding.errors.js';
import type { OnboardingEntity } from './onboarding.entity.js';
import { OnboardingMapper } from './onboarding.mapper.js';
import {
  OnboardingStore,
  type Mutation,
  type PendingEvent,
} from './onboarding.store.js';
import {
  isUpstreamProblem,
  KairosGateway,
  PolisGateway,
  ProxenosGateway,
  PylonGateway,
  type Created,
  type GroupKind,
  type PersonInvitation,
} from './upstream/index.js';

type Response = ApiTypes.OnboardingResponse;

/** Who is asking, and the token Initium passes on to Polis and Pylon. */
export interface Caller {
  principal: Principal;
  token: string;
}

/**
 * The onboarding's steps (initium/CLAUDE.md). Each step checks the rules,
 * records its plan, calls Polis or Pylon with the person's token item by
 * item, recording each ID as it comes back (so a retry resumes), and is
 * done when everything exists. Nothing here holds a transaction open across
 * a call to another service.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    private readonly store: OnboardingStore,
    private readonly mapper: OnboardingMapper,
    private readonly polis: PolisGateway,
    private readonly pylon: PylonGateway,
    private readonly kairos: KairosGateway,
    private readonly kitProjects: KitProjects,
    private readonly proxenos: ProxenosGateway,
  ) {}

  async start(
    principal: Principal,
  ): Promise<{ onboarding: Response; created: boolean }> {
    assertPerson(principal);
    const { onboarding, created } = await this.store.start(principal.sub);
    return { onboarding: this.mapper.toResponse(onboarding), created };
  }

  async list(
    principal: Principal,
    query: ApiTypes.ListOnboardingsData['query'],
  ): Promise<Page<Response>> {
    assertPerson(principal);
    const page = await this.store.page(principal.sub, query?.status, {
      limit: query?.limit ?? 50,
      cursor: query?.cursor,
    });
    return mapPage(page, (o) => this.mapper.toResponse(o));
  }

  async get(id: string, principal: Principal): Promise<Response> {
    assertPerson(principal);
    return this.mapper.toResponse(await this.store.get(id, principal.sub));
  }

  // ---------- organization ----------

  async organization(
    id: string,
    { principal, token }: Caller,
    body: ApiTypes.OrganizationStepRequest,
  ): Promise<Response> {
    assertPerson(principal);
    const sub = principal.sub;
    const before = await this.change(id, sub, (o) => {
      assertOpen(o.status);
      const step = o.steps.organization;
      const same = step.name === body.name && step.slug === body.slug;
      mayRun(o.steps, 'organization', same);
      return false;
    });
    if (before.steps.organization.status === 'done')
      return this.respond(before);

    let organizationId: string;
    try {
      organizationId = (await this.polis.createOrganization(token, body)).id;
    } catch (error) {
      // An earlier attempt created it, but its answer was lost.
      if (!isUpstreamProblem(error, 'ORGANIZATION_SLUG_TAKEN')) throw error;
      const owned = await this.polis.ownedOrganizationBySlug(
        token,
        sub,
        body.slug,
      );
      if (!owned) throw error;
      organizationId = owned;
    }

    return this.respond(
      await this.change(id, sub, (o) => {
        // Done meanwhile by a concurrent request (with the same slug, so the
        // same organization).
        if (o.steps.organization.status === 'done') return false;
        o.organizationId = organizationId;
        o.steps.organization = {
          status: 'done',
          organizationId,
          name: body.name,
          slug: body.slug,
        };
        return [finished(o, 'organization', 'done', [organizationId])];
      }),
    );
  }

  // ---------- departments and teams ----------

  async structure(
    id: string,
    caller: Caller,
    body: ApiTypes.StructureStepRequest,
  ): Promise<Response> {
    const plan = asValidation(() => structurePlan(body));
    const sub = caller.principal.sub;
    const started = await this.change(id, sub, (o) => {
      this.assertOrganizationStep(o, caller.principal);
      const step = o.steps.structure;
      const compatible =
        step.status === 'done'
          ? samePlan(step.departments, plan.departments, ['departmentId']) &&
            samePlan(step.teams, plan.teams, ['teamId'])
          : keepsCreated(
              step.departments,
              plan.departments,
              'key',
              'departmentId',
            ) && keepsCreated(step.teams, plan.teams, 'key', 'teamId');
      if (!mayRun(o.steps, 'structure', compatible)) return false;
      step.departments = withCreated(
        step.departments,
        plan.departments,
        'key',
        ['departmentId'],
      );
      step.teams = withCreated(step.teams, plan.teams, 'key', ['teamId']);
      step.status = 'in_progress';
      return [];
    });
    if (started.steps.structure.status === 'done') return this.respond(started);
    const organizationId = started.organizationId!;

    let current = started;
    for (const [
      index,
      department,
    ] of started.steps.structure.departments.entries()) {
      if (department.departmentId) continue;
      const departmentId = await this.createOrAdopt(
        caller,
        organizationId,
        'department',
        department.slug,
        () =>
          this.polis.createDepartment(caller.token, organizationId, {
            name: department.name,
            slug: department.slug,
            description: department.description,
          }),
      );
      current = await this.change(id, sub, (o) => {
        o.steps.structure.departments[index].departmentId = departmentId;
        return [];
      });
    }
    for (const [index, team] of current.steps.structure.teams.entries()) {
      if (team.teamId) continue;
      const ids = team.departmentKeys.map(
        (key) =>
          current.steps.structure.departments.find((d) => d.key === key)!
            .departmentId!,
      );
      const teamId = await this.createOrAdopt(
        caller,
        organizationId,
        'team',
        team.slug,
        () =>
          this.polis.createTeam(caller.token, organizationId, {
            name: team.name,
            slug: team.slug,
            description: team.description,
            departmentIds: ids,
          }),
      );
      current = await this.change(id, sub, (o) => {
        o.steps.structure.teams[index].teamId = teamId;
        return [];
      });
    }

    return this.respond(
      await this.change(id, sub, (o) => {
        const step = o.steps.structure;
        if (step.status === 'done') return false;
        step.status = 'done';
        return [
          finished(o, 'structure', 'done', [
            ...step.departments.map((d) => d.departmentId!),
            ...step.teams.map((t) => t.teamId!),
          ]),
        ];
      }),
    );
  }

  // ---------- the first project ----------

  async project(
    id: string,
    caller: Caller,
    body: ApiTypes.ProjectStepRequest,
  ): Promise<Response> {
    const sub = caller.principal.sub;
    const plan = {
      name: body.name.trim(),
      slug: body.slug,
      description: body.description ?? '',
      departmentKey: body.departmentKey ?? null,
    };
    const kit = body.starterKit
      ? {
          versionId: body.starterKit.versionId,
          parameters: body.starterKit.parameters ?? {},
          setupAgent: body.starterKit.setupAgent ?? null,
          repositoryId: body.starterKit.repositoryId ?? null,
          newRepository: body.starterKit.newRepository ?? null,
        }
      : null;
    if (kit?.repositoryId && kit.newRepository) {
      throw invalid(
        '/starterKit/newRepository',
        'Choose an existing repository or a new one, not both.',
      );
    }
    const before = await this.change(id, sub, (o) => {
      this.assertOrganizationStep(o, caller.principal);
      const step = o.steps.project;
      const same =
        step.name === plan.name &&
        step.slug === plan.slug &&
        step.description === plan.description &&
        step.departmentKey === plan.departmentKey &&
        sameKit(step.starterKit, kit);
      if (!mayRun(o.steps, 'project', same)) return false;
      if (kit?.newRepository) {
        const github = o.steps.github;
        if (github.status !== 'done' || !github.installationId) {
          throw invalid(
            '/starterKit/newRepository',
            'Choose the GitHub installation first (the github step).',
          );
        }
        if (github.accountType !== 'Organization') {
          throw invalid(
            '/starterKit/newRepository',
            `New repositories are made on a GitHub organization; ${github.account ?? 'this installation'} is a personal account.`,
          );
        }
      }
      if (plan.departmentKey) {
        asValidation(() =>
          assertDepartmentKeys(
            o.steps,
            [plan.departmentKey!],
            () => '/departmentKey',
          ),
        );
      }
      return false;
    });
    if (before.steps.project.status === 'done') return this.respond(before);
    const organizationId = before.organizationId!;
    const departmentId = plan.departmentKey
      ? departmentIds(before.steps, [plan.departmentKey])[0]
      : null;

    let projectId: string;
    let starterKit: OnboardingSteps['project']['starterKit'] = null;
    let makesAutomation = false;
    if (kit) {
      // The same request gives the same plan, whose application resumes.
      const made = await this.kitProjects.make(
        organizationId,
        caller,
        {
          versionId: kit.versionId,
          parameters: kit.parameters,
          setupAgent: kit.setupAgent,
          repositoryId: kit.repositoryId,
          newRepository: kit.newRepository
            ? {
                ...kit.newRepository,
                installationId: before.steps.github.installationId!,
              }
            : null,
          project: {
            name: plan.name,
            slug: plan.slug,
            description: plan.description,
            departmentId,
          },
        },
        `onboarding:${id}:project:${createHash('sha256')
          .update(canonicalJson({ plan, kit }))
          .digest('hex')
          .slice(0, 32)}`,
      );
      projectId = made.projectId;
      makesAutomation = made.makesAutomation;
      starterKit = {
        ...kit,
        planId: made.planId,
        planApplicationId: made.planApplicationId,
        serviceAccountId: made.serviceAccountId,
        setupTaskId: made.setupTaskId,
        linkedRepositoryId: made.repositoryId,
      };
    } else {
      projectId = await this.createOrAdopt(
        caller,
        organizationId,
        'project',
        plan.slug,
        () =>
          this.polis.createProject(caller.token, organizationId, {
            name: plan.name,
            slug: plan.slug,
            description: plan.description,
            departmentId,
          }),
      );
    }

    let finishedHere = false;
    const after = await this.change(id, sub, (o) => {
      finishedHere = o.steps.project.status !== 'done';
      if (!finishedHere) return false;
      o.steps.project = { status: 'done', projectId, ...plan, starterKit };
      return [finished(o, 'project', 'done', [projectId])];
    });
    // A kit's own automation starts its agents; a second would start them twice.
    if (finishedHere && !makesAutomation) {
      await this.startAgentsOnWork(caller, organizationId, projectId);
    }
    return this.respond(after);
  }

  /**
   * The automation that starts agents on the project's work. Only the
   * request that finished the step makes it, once: two would start every
   * agent twice. Without it the project works, so a refusal doesn't undo the
   * step; Iris says on the work that nothing starts its agent.
   */
  private async startAgentsOnWork(
    caller: Caller,
    organizationId: string,
    projectId: string,
  ): Promise<void> {
    try {
      await this.kairos.createWorkAutomation(
        caller.token,
        organizationId,
        projectId,
      );
    } catch (error) {
      this.logger.warn(
        `Project ${projectId} has no automation for assigned work: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // ---------- the model key ----------

  async modelKey(
    id: string,
    caller: Caller,
    body: ApiTypes.ModelKeyStepRequest,
  ): Promise<Response> {
    asValidation(() => assertModelKey(body));
    const sub = caller.principal.sub;
    const before = await this.change(id, sub, (o) => {
      this.assertOrganizationStep(o, caller.principal);
      mayRun(o.steps, 'modelKey', true);
      return false;
    });

    // Passed on, never kept: Pylon stores it in OpenBao.
    await this.pylon.setOrganizationModelKey(
      caller.token,
      before.organizationId!,
      body.provider,
      { apiKey: body.apiKey, baseUrl: body.baseUrl },
    );

    return this.respond(
      await this.change(id, sub, (o) => {
        const first = o.steps.modelKey.status !== 'done';
        o.steps.modelKey = { status: 'done', provider: body.provider };
        return first ? [finished(o, 'modelKey', 'done', [])] : [];
      }),
    );
  }

  // ---------- GitHub ----------

  /**
   * The installation the organization connected (connecting is Proxenos's,
   * through Atlas), checked with the person's token and recorded, so the
   * project's kit can have a repository in it. Choosing again replaces it.
   */
  async github(
    id: string,
    caller: Caller,
    body: ApiTypes.GitHubStepRequest,
  ): Promise<Response> {
    const sub = caller.principal.sub;
    const before = await this.change(id, sub, (o) => {
      this.assertOrganizationStep(o, caller.principal);
      mayRun(o.steps, 'github', true);
      return false;
    });
    const installation = await this.proxenos.installation(
      caller.token,
      before.organizationId!,
      body.installationId,
    );
    if (installation.status !== 'active') {
      throw new OnboardingError(
        `The GitHub installation on ${installation.account.login} is ${installation.status}.`,
        'INSTALLATION_NOT_ACTIVE',
      );
    }
    return this.respond(
      await this.change(id, sub, (o) => {
        const first = o.steps.github.status !== 'done';
        o.steps.github = {
          status: 'done',
          installationId: installation.id,
          account: installation.account.login,
          accountType: installation.account.type,
        };
        return first
          ? [finished(o, 'github', 'done', [])]
          : // Chosen again: no event, as with the model key.
            [];
      }),
    );
  }

  // ---------- colleagues ----------

  async invitations(
    id: string,
    caller: Caller,
    body: ApiTypes.InvitationsStepRequest,
  ): Promise<Response> {
    const sub = caller.principal.sub;
    const progress: (keyof InvitationItem)[] = [
      'personId',
      'invitationId',
      'membershipId',
      'outcome',
    ];
    const started = await this.change(id, sub, (o) => {
      this.assertOrganizationStep(o, caller.principal);
      const plan = asValidation(() =>
        invitationsPlan(o.steps, body.invitations),
      );
      const step = o.steps.invitations;
      const compatible =
        step.status === 'done'
          ? samePlan(step.invitations, plan, progress)
          : keepsCreated(step.invitations, plan, 'email', 'personId');
      if (!mayRun(o.steps, 'invitations', compatible)) return false;
      step.invitations = withCreated(step.invitations, plan, 'email', progress);
      step.status = 'in_progress';
      return [];
    });
    if (started.steps.invitations.status === 'done')
      return this.respond(started);
    const organizationId = started.organizationId!;

    for (const [
      index,
      invitation,
    ] of started.steps.invitations.invitations.entries()) {
      if (invitation.outcome !== 'pending') continue;
      const person = await this.person(
        caller,
        organizationId,
        started.steps,
        invitation,
      );
      await this.change(id, sub, (o) => {
        o.steps.invitations.invitations[index].personId = person.id;
        return [];
      });
      const invited = await this.invite(
        caller,
        organizationId,
        person.id,
        invitation,
      );
      await this.change(id, sub, (o) => {
        const item = o.steps.invitations.invitations[index];
        item.invitationId = invited?.id ?? null;
        item.membershipId = invited?.membershipId ?? null;
        item.outcome =
          !invited || invited.status === 'accepted' ? 'member' : 'invited';
        return [];
      });
    }

    return this.respond(
      await this.change(id, sub, (o) => {
        const step = o.steps.invitations;
        if (step.status === 'done') return false;
        step.status = 'done';
        return [
          finished(
            o,
            'invitations',
            'done',
            step.invitations.map((i) => i.personId!),
          ),
        ];
      }),
    );
  }

  // ---------- skipping, completing, abandoning ----------

  async skip(
    id: string,
    principal: Principal,
    step: SkippableStep,
  ): Promise<Response> {
    assertPerson(principal);
    return this.respond(
      await this.change(id, principal.sub, (o) => {
        assertOpen(o.status);
        return skip(o.steps, step) ? [finished(o, step, 'skipped', [])] : false;
      }),
    );
  }

  async complete(id: string, principal: Principal): Promise<Response> {
    assertPerson(principal);
    return this.respond(
      await this.change(id, principal.sub, (o) => {
        if (o.status === 'completed') return false;
        assertOpen(o.status);
        const skipped = complete(o.steps);
        o.status = 'completed';
        o.completedAt = new Date();
        return [
          ...skipped.map((step) => finished(o, step, 'skipped', [])),
          { eventType: 'onboarding.completed', payload: closed(o) },
        ];
      }),
    );
  }

  async abandon(id: string, principal: Principal): Promise<Response> {
    assertPerson(principal);
    return this.respond(
      await this.change(id, principal.sub, (o) => {
        if (!assertMayAbandon(o.status)) return false;
        o.status = 'abandoned';
        return [{ eventType: 'onboarding.abandoned', payload: closed(o) }];
      }),
    );
  }

  // ---------- helpers ----------

  /**
   * Steps after the organization: still open, the organization done, and the
   * caller's token for that organization (which Polis and Pylon check).
   */
  private assertOrganizationStep(
    o: OnboardingEntity,
    principal: Principal,
  ): void {
    assertPerson(principal);
    assertOpen(o.status);
    if (o.steps.organization.status !== 'done') {
      throw new OnboardingError(
        'Create the organization first.',
        'ORGANIZATION_REQUIRED',
      );
    }
    if (principal.organizationId !== o.organizationId) {
      throw new ProblemException(
        403,
        'ORGANIZATION_TOKEN_REQUIRED',
        `This step needs a token for organization ${o.organizationId} (resource urn:aether-os:org:${o.organizationId} at Pistis).`,
        { organizationId: o.organizationId },
      );
    }
  }

  /**
   * Creates a department, team or project; a slug Polis has already is taken
   * over if the same person created it (an earlier attempt whose answer was
   * lost), and refused otherwise.
   */
  private async createOrAdopt(
    { principal, token }: Caller,
    organizationId: string,
    kind: GroupKind,
    slug: string,
    create: () => Promise<Created>,
  ): Promise<string> {
    try {
      return (await create()).id;
    } catch (error) {
      if (!isUpstreamProblem(error, `${kind.toUpperCase()}_SLUG_TAKEN`)) {
        throw error;
      }
      const existing = await this.polis.findBySlug(
        token,
        organizationId,
        kind,
        slug,
      );
      if (existing?.createdBy !== principal.sub) throw error;
      return existing.id;
    }
  }

  /** The colleague's person in Polis: created, or the one with their address. */
  private async person(
    { token }: Caller,
    organizationId: string,
    steps: OnboardingSteps,
    invitation: InvitationItem,
  ) {
    if (invitation.personId) {
      const found = await this.polis.findPersonByEmail(
        token,
        organizationId,
        invitation.email,
      );
      if (found) return found;
    }
    try {
      return await this.polis.createPerson(token, organizationId, {
        name: invitation.name,
        email: invitation.email,
        departmentIds: departmentIds(steps, invitation.departmentKeys),
      });
    } catch (error) {
      if (!isUpstreamProblem(error, 'PERSON_EMAIL_TAKEN')) throw error;
      const found = await this.polis.findPersonByEmail(
        token,
        organizationId,
        invitation.email,
      );
      if (!found) throw error;
      return found;
    }
  }

  /**
   * Invites the colleague's person in Polis, which grants the role once
   * they're linked to a user with a verified address (at once when they've
   * signed up). Null when they have access already; the pending invitation
   * of an earlier attempt when there is one.
   */
  private async invite(
    { token }: Caller,
    organizationId: string,
    personId: string,
    invitation: InvitationItem,
  ): Promise<PersonInvitation | null> {
    try {
      return await this.polis.invitePerson(token, organizationId, personId, {
        role: invitation.role,
      });
    } catch (error) {
      if (isUpstreamProblem(error, 'PERSON_HAS_ACCESS')) return null;
      if (!isUpstreamProblem(error, 'INVITATION_PENDING')) throw error;
      return this.polis.personInvitation(token, organizationId, personId);
    }
  }

  /** A change, with the onboarding's rules turned into problems. */
  private async change(id: string, sub: string, mutate: Mutation) {
    try {
      return await this.store.change(id, sub, mutate);
    } catch (error) {
      if (error instanceof OnboardingRuleError) {
        throw new OnboardingError(error.message, error.code);
      }
      throw error;
    }
  }

  private respond(onboarding: OnboardingEntity): Response {
    return this.mapper.toResponse(onboarding);
  }
}

function assertPerson(principal: Principal): void {
  if (principal.subType !== 'user') {
    throw new ForbiddenException('Only a person onboards.');
  }
}

/** A `PlanError` as a validation problem pointing at the field. */
function invalid(pointer: string, detail: string): ValidationProblemException {
  return new ValidationProblemException([
    { pointer, parameter: null, code: 'INVALID', detail },
  ]);
}

function asValidation<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (!(error instanceof PlanError)) throw error;
    throw new ValidationProblemException([
      {
        pointer: error.pointer,
        parameter: null,
        code: 'INVALID',
        detail: error.message,
      },
    ]);
  }
}

function assertModelKey(body: ApiTypes.ModelKeyStepRequest): void {
  if (body.provider === 'ollama') {
    if (!body.baseUrl)
      throw new PlanError('/baseUrl', 'Ollama needs its server’s baseUrl.');
    return;
  }
  if (body.baseUrl)
    throw new PlanError('/baseUrl', 'Only ollama takes a baseUrl.');
  if (!body.apiKey)
    throw new PlanError('/apiKey', `${body.provider} needs an apiKey.`);
}

function finished(
  o: OnboardingEntity,
  step: Step,
  outcome: 'done' | 'skipped',
  createdIds: string[],
): PendingEvent {
  return {
    eventType: 'onboarding.step-finished',
    payload: {
      onboardingId: o.id,
      userId: o.userSub,
      step,
      outcome,
      createdIds,
    },
  };
}

function closed(o: OnboardingEntity) {
  return {
    onboardingId: o.id,
    userId: o.userSub,
    steps: Object.fromEntries(
      STEPS.map((s) => [s, o.steps[s].status]),
    ) as Record<Step, OnboardingSteps[Step]['status']>,
  };
}
