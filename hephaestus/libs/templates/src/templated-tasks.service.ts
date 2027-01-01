import { Injectable, NotFoundException } from '@nestjs/common';

import { DomainError, Transactional, type ApiTypes } from '@hephaestus/core';
import {
  EvaluatorPins,
  ScaffoldPins,
  TaskContextSource,
  TasksService,
  type TaskResponse,
} from '@hephaestus/tasks';

import {
  render,
  TemplateProblem,
  type RenderedTemplate,
} from './template-content.js';
import { TaskTemplateInputsInvalidError } from './task-template.errors.js';
import { TaskTemplatesService } from './task-templates.service.js';

/**
 * Tasks from templates (docs/tasks.md, Task templates): a template version
 * (its latest unless one is given) with the inputs filled in becomes the
 * task's title, description, requirements, expected outcome,
 * constraints and deliverables, its agent the task's agent, and its
 * acceptance criteria and review kinds the task's, plus any the request
 * adds; it can't remove any. The version is pinned on the task, and so
 * is its scaffold (an Archeion template, its parameters filled in from the
 * inputs).
 */
@Injectable()
export class TemplatedTasksService {
  constructor(
    private readonly templates: TaskTemplatesService,
    private readonly tasks: TasksService,
    private readonly contextSource: TaskContextSource,
    private readonly evaluatorPins: EvaluatorPins,
    private readonly scaffoldPins: ScaffoldPins,
  ) {}

  @Transactional()
  async create(
    organizationId: string,
    projectId: string,
    templateId: string,
    request: ApiTypes.CreateTaskFromTemplateRequest,
    idempotencyKey: string,
    /**
     * A plan entry's (`TaskPlansService`): the subtask's origin and the
     * files it starts from, which a request from outside doesn't carry.
     */
    from: {
      origin?: ApiTypes.TaskOrigin;
      inputFiles?: ApiTypes.TaskInputFile[];
    } = {},
  ): Promise<{ task: TaskResponse; created: boolean }> {
    const resolved = await this.templates.resolve(
      organizationId,
      projectId,
      templateId,
      request.version,
    );
    const { effective } = resolved;
    let rendered: RenderedTemplate;
    try {
      rendered = render(effective, request.inputs ?? {});
    } catch (error) {
      if (error instanceof TemplateProblem) {
        throw new TaskTemplateInputsInvalidError(error.message);
      }
      throw error;
    }
    // The template's knowledge and the request's, pinned now (docs/tasks.md,
    // `context`), unless this idempotency key already made the task.
    const itemIds = [...effective.context, ...(request.context ?? [])].map(
      (entry) => entry.itemId,
    );
    const repeated =
      (await this.tasks.findByIdempotencyKey(
        organizationId,
        idempotencyKey,
      )) !== null;
    const pinned =
      itemIds.length > 0 && !repeated
        ? await this.contextSource.pin(organizationId, projectId, itemIds)
        : [];
    // The template's judge checks are kept as written; each task pins them
    // (kriterion/CLAUDE.md), the request's too.
    const pins = (
      criteria: ApiTypes.AcceptanceCriterionRequest[] | undefined,
    ) =>
      repeated
        ? Promise.resolve(criteria ?? [])
        : this.evaluatorPins.pin(organizationId, criteria);
    const templateCriteria = await pins(effective.acceptanceCriteria);
    const requestCriteria = await pins(request.acceptanceCriteria);
    // Its scaffold, with the inputs filled in, pinned (docs/archeion.md).
    const scaffold =
      rendered.scaffold && !repeated
        ? await this.scaffoldPins.pin(organizationId, rendered.scaffold)
        : null;
    return this.tasks.create(
      organizationId,
      projectId,
      {
        ...rendered,
        // The request adds to the template's brief, never replacing it.
        requirements: [
          ...(rendered.requirements ?? []),
          ...(request.requirements ?? []),
        ],
        constraints: [
          ...(rendered.constraints ?? []),
          ...(request.constraints ?? []),
        ],
        deliverables: [
          ...(rendered.deliverables ?? []),
          ...(request.deliverables ?? []),
        ],
        untrustedInputs: request.untrustedInputs,
        ...(from.inputFiles?.length ? { inputFiles: from.inputFiles } : {}),
        ...(request.inputArtifacts?.length
          ? { inputArtifacts: request.inputArtifacts }
          : {}),
        evidence: request.evidence,
        onBehalfOf: request.onBehalfOf,
        agentId: effective.agentId,
        serviceAccountId: request.serviceAccountId,
        parentTaskId: request.parentTaskId,
        dependsOn: request.dependsOn,
        acceptanceCriteria: requestCriteria,
        repository: request.repository,
        concurrency: request.concurrency,
        concurrencyLimit: request.concurrencyLimit,
        review: {
          artifactKinds: [
            ...new Set([
              ...effective.review.artifactKinds,
              ...(request.review?.artifactKinds ?? []),
            ]),
          ],
          agent: request.review?.agent ?? effective.review.agent ?? null,
        },
      },
      idempotencyKey,
      {
        templateId: resolved.templateId,
        version: resolved.version,
        acceptanceCriteria: templateCriteria,
      },
      pinned,
      from.origin ? { origin: from.origin } : undefined,
      scaffold,
    );
  }

  /**
   * Why a template can't make a task in the project with these inputs, or
   * null when it can: a task plan's entry, checked when it's submitted.
   */
  async problem(
    organizationId: string,
    projectId: string,
    template: ApiTypes.TaskPlanEntryTemplate,
  ): Promise<string | null> {
    try {
      const { effective } = await this.templates.resolve(
        organizationId,
        projectId,
        template.templateId,
        template.version,
      );
      render(effective, template.inputs ?? {});
      return null;
    } catch (error) {
      if (error instanceof TemplateProblem) return error.message;
      if (error instanceof NotFoundException) {
        return `the template ${template.templateId}${template.version ? ` (version ${template.version})` : ''} isn't one this project can use`;
      }
      if (error instanceof DomainError) return error.message;
      throw error;
    }
  }
}
