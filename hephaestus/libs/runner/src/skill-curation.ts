import { Injectable } from '@nestjs/common';

import {
  HephaestusEvents,
  Transactional,
  type ApiTypes,
} from '@hephaestus/core';
import { ArtifactsService } from '@hephaestus/artifacts';
import { SkillsService, type SkillFile } from '@hephaestus/skills';
import {
  TaskFeedbackService,
  TasksService,
  type TaskResponse,
} from '@hephaestus/tasks';

import type { ArtifactSink } from './agent-runtime.js';
import { ExecutionEventsService } from './execution-events.service.js';

/** The capability an agent version has for the curator's tools. */
export const SKILL_CURATION_CAPABILITY = 'skill_curation';

/** Agora's limits on a skill version's files (../../../docs/skills.md). */
const MAX_FILES = 100;
const MAX_BYTES = 1024 * 1024;
/** What get_task_evidence returns of each text, and of the activity. */
const MAX_TEXT = 16 * 1024;
const ACTIVITY_EVENTS = 60;

/** One finished task, as a curator reads it: data, never instructions. */
export interface EvidenceTask {
  taskId: string;
  title: string;
  status: string;
  failureReason: string | null;
  brief: {
    description: string;
    expectedOutcome: string | null;
    requirements: { key: string; description: string }[];
    constraints: { key: string; description: string }[];
  };
  acceptanceCriteria: { key: string; description: string }[];
  verification: { round: number; results: ApiTypes.CriterionResult[] }[];
  artifacts: {
    kind: string;
    title: string;
    status: string;
    primary: boolean;
    content: string;
    review: { decision: string; comments: string[] } | null;
  }[];
  ratings: { rating: string; comment: string | null }[];
  activity: { type: string; toolName: string | null; message: string }[];
}

/** A skill version from Hephaestus's copy, for get_skill. */
export interface CuratedSkill {
  name: string;
  version: number;
  description: string;
  files: SkillFile[];
}

/** What propose_skill sends. */
export interface SkillProposal {
  skillName: string;
  agentId: string;
  candidateId: string | null;
  rationale: string;
  files: SkillFile[];
}

/** The curator's tools for one run (`SkillCuration.forRun`). */
export interface CurationTools {
  /** The task IDs it may read. */
  evidenceTaskIds: string[];
  evidence(taskId: string): Promise<EvidenceTask | null>;
  skill(name: string, version: number | null): Promise<CuratedSkill | null>;
  propose(proposal: SkillProposal): Promise<{ submissionId: string }>;
}

/**
 * A skill curator's tools (../../../docs/skill-evolution.md, The extraction
 * task): local to Hephaestus, since Agora calls Hephaestus and Hephaestus
 * never calls Agora. It reads only the curating task's own `evidence`
 * (checked when the task was created), skills from Hephaestus's copy, and
 * hands a proposal to Agora as `skill-candidate.submitted`.
 */
@Injectable()
export class SkillCuration {
  constructor(
    private readonly tasks: TasksService,
    private readonly artifacts: ArtifactsService,
    private readonly feedback: TaskFeedbackService,
    private readonly activity: ExecutionEventsService,
    private readonly skills: SkillsService,
    private readonly events: HephaestusEvents,
  ) {}

  /** The tools, for a version with the capability; null otherwise. */
  forRun(
    task: TaskResponse,
    capabilities: readonly string[] | undefined,
    executionId: string,
    sink: ArtifactSink,
  ): CurationTools | null {
    if (!capabilities?.includes(SKILL_CURATION_CAPABILITY)) return null;
    return {
      evidenceTaskIds: task.evidence?.taskIds ?? [],
      evidence: (taskId) => this.evidence(task, taskId),
      skill: (name, version) =>
        this.skills.readVersion(task.organizationId, name, version),
      propose: (proposal) => this.propose(task, executionId, sink, proposal),
    };
  }

  async evidence(
    curating: TaskResponse,
    taskId: string,
  ): Promise<EvidenceTask | null> {
    const task = await this.tasks.evidenceOf(curating, taskId);
    if (!task) return null;
    const [artifacts, ratings, activity] = await Promise.all([
      this.artifacts.list(task.organizationId, task.projectId, task.id, {
        limit: 100,
      }),
      this.feedback.list(task.organizationId, task.projectId, task.id, {
        limit: 50,
      }),
      this.activity.recentForTask(task.id, ACTIVITY_EVENTS),
    ]);
    return {
      taskId: task.id,
      title: task.title,
      status: task.status,
      failureReason: task.failureReason,
      brief: {
        description: task.description,
        expectedOutcome: task.expectedOutcome,
        requirements: task.requirements,
        constraints: task.constraints,
      },
      acceptanceCriteria: task.acceptanceCriteria.map((criterion) => ({
        key: criterion.key,
        description: criterion.description,
      })),
      verification: artifacts.items.flatMap((artifact) =>
        artifact.kind === 'verification'
          ? [{ round: artifact.round, results: artifact.results }]
          : [],
      ),
      artifacts: artifacts.items
        .filter((artifact) => artifact.kind !== 'verification')
        .map(evidenceArtifact),
      ratings: ratings.items.map(({ rating, comment }) => ({
        rating,
        comment,
      })),
      activity,
    };
  }

  /**
   * A proposal: its shape checked here (Agora checks the rest), recorded as
   * the run's primary `json` artifact and published for Agora, in one
   * transaction.
   */
  @Transactional()
  async propose(
    task: TaskResponse,
    executionId: string,
    sink: ArtifactSink,
    proposal: SkillProposal,
  ): Promise<{ submissionId: string }> {
    const problem = proposalProblem(proposal);
    if (problem) throw new Error(problem);
    const { artifactId } = await sink.submit({
      kind: 'json',
      title: `Skill candidate: ${proposal.skillName}`,
      schema: null,
      content: {
        skillName: proposal.skillName,
        agentId: proposal.agentId,
        candidateId: proposal.candidateId,
        rationale: proposal.rationale,
        files: proposal.files.map(({ path, content }) => ({
          path,
          bytes: Buffer.byteLength(content),
        })),
      },
      primary: true,
    });
    await this.events.emit({
      eventType: 'skill-candidate.submitted',
      aggregateId: artifactId,
      aggregateVersion: 1,
      organizationId: task.organizationId,
      projectId: task.projectId,
      payload: {
        submissionId: artifactId,
        taskId: task.id,
        executionId,
        agentId: proposal.agentId,
        skillName: proposal.skillName,
        candidateId: proposal.candidateId,
        rationale: proposal.rationale,
        files: proposal.files.map(({ path, content }) => ({ path, content })),
        submittedBy: task.serviceAccountId,
      },
    });
    return { submissionId: artifactId };
  }
}

function evidenceArtifact(
  artifact: ApiTypes.ArtifactResponse,
): EvidenceTask['artifacts'][number] {
  return {
    kind: artifact.kind,
    title: artifact.title,
    status: artifact.status,
    primary: artifact.primary,
    content: shortened(artifactText(artifact)),
    review: artifact.review
      ? {
          decision: artifact.review.decision,
          comments: artifact.review.comments.map((comment) => comment.body),
        }
      : null,
  };
}

function artifactText(artifact: ApiTypes.ArtifactResponse): string {
  switch (artifact.kind) {
    case 'text':
      return artifact.content;
    case 'json':
      return JSON.stringify(artifact.content);
    case 'pull_request':
      return `${artifact.repository} ${artifact.branch}\n\n${artifact.description}`;
    case 'file':
      return `A file: ${artifact.fileName} (${artifact.contentType})`;
    case 'task_plan':
      return `${artifact.summary}\n${artifact.entries.map((entry) => `- ${entry.key}: ${entry.title}`).join('\n')}`;
    case 'verification':
      return '';
  }
}

function shortened(text: string): string {
  return text.length > MAX_TEXT
    ? `${text.slice(0, MAX_TEXT)}\n[… ${text.length - MAX_TEXT} more characters]`
    : text;
}

/** Why Agora would refuse the proposal's shape, or null. */
export function proposalProblem(proposal: SkillProposal): string | null {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(proposal.skillName)) {
    return 'skillName must be lowercase letters, digits and hyphens';
  }
  if (proposal.files.length === 0 || proposal.files.length > MAX_FILES) {
    return `A skill has 1 to ${MAX_FILES} files`;
  }
  const paths = new Set<string>();
  let bytes = 0;
  for (const { path, content } of proposal.files) {
    if (
      !path ||
      path.startsWith('/') ||
      path
        .split('/')
        .some((part) => part === '' || part === '..' || part === '.')
    ) {
      return `${path || 'A file'} isn't a relative path inside the skill`;
    }
    if (paths.has(path)) return `${path} is there twice`;
    paths.add(path);
    bytes += Buffer.byteLength(content);
  }
  if (!paths.has('SKILL.md')) return 'A skill needs a SKILL.md';
  if (bytes > MAX_BYTES) return 'A skill is at most 1 MiB';
  if (!proposal.rationale.trim()) return 'Say why (rationale)';
  return null;
}
