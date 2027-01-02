import type { NewArtifact } from '@hephaestus/artifacts';

import type { ExecutionActivity } from './execution-activity.js';
import type { AgentVersion, ApiTypes } from '@hephaestus/core';
import type { PinnedKnowledge, TaskResponse } from '@hephaestus/tasks';

import type { Sandbox } from './sandbox-provisioner.js';
import type { CurationTools } from './skill-curation.js';

export interface AgentRunInput {
  task: TaskResponse;
  executionId: string;
  /** The task's pinned agent version. */
  agentVersion: AgentVersion;
  /** Null when the agent version needs none (`runtime.sandboxRequired`). */
  sandbox: Sandbox | null;
  /**
   * The task token (Pistis, token exchange): the service account, limited to
   * the task's project. For the agent's calls to Aether-os; never logged or
   * stored.
   */
  token: string;
  /**
   * The execution's activity log (docs/tasks.md, Activity): the runtime
   * records each model call and tool call into it. Absent: nothing kept.
   */
  activity?: ExecutionActivity;
  /** Where the agent records what it produces (docs/tasks.md, Artifacts). */
  artifacts: ArtifactSink;
  /**
   * For a revision run: the drafts reviewers sent back, each with their
   * comments (`review`). The agent revises each (`revisionOf`). Empty
   * otherwise.
   */
  revisions: ApiTypes.ArtifactResponse[];
  /**
   * After a verification round with failures: the criteria that failed and
   * what their checks said. The agent fixes them (in the same sandbox, with
   * its earlier artifacts kept). Empty on a first run.
   */
  failedChecks: FailedCheck[];
  /**
   * What the task's reviewing agent sent back (docs/agent-reviews.md): its
   * blocking findings, for the agent to fix in the same sandbox. Absent or
   * empty otherwise.
   */
  findings?: ApiTypes.AgentReviewFinding[];
  /**
   * This run is a review of another agent's result (docs/agent-reviews.md):
   * the agent gets that instead of the task to do, and answers with
   * `submit_review` instead of artifacts. Absent for a run that does a task.
   */
  review?: AgentReviewRequest;
  /**
   * The repository checked out in the sandbox, when the task works in one
   * (docs/git.md): the agent commits there; only commits are kept.
   */
  repository?: AgentRepository | null;
  /**
   * The files the task starts from, copied into the sandbox (Loculus,
   * docs/files.md). Absent or empty without any.
   */
  inputFiles?: AgentInputFile[];
  /**
   * The artifacts the task starts from (docs/tasks.md, Inputs from
   * dependencies): their text for the prompt, their files in the sandbox.
   * Absent or empty without any.
   */
  inputArtifacts?: AgentInputArtifact[];
  /**
   * For a runtime without a sandbox (a routine): the files the task starts
   * from (its input files, then its input artifacts' files), to download
   * rather than find in `/workspace/inputs`. Absent or empty otherwise.
   */
  linkedFiles?: AgentLinkedFile[];
  /**
   * What the task's scaffold wrote before the agent ran (docs/archeion.md,
   * Scaffolds on tasks): the prompt's "Starting point". Absent without one.
   */
  scaffold?: ApiTypes.ExecutionScaffold | null;
  /**
   * Project knowledge pinned on the task (docs/tasks.md, `context`): reference
   * material for the prompt, at the versions the task got. Absent or empty
   * without any.
   */
  context?: PinnedKnowledge[];
  /**
   * After the task tree's branch moved and the agent's commits conflict
   * with it (docs/git.md): a rebase onto the branch is in progress in the
   * repository, stopped at these conflicts, for the agent to resolve and
   * continue. Absent or null otherwise.
   */
  conflict?: BranchConflict | null;
  /**
   * A subtask of the task's plan failed (docs/tasks.md, Subtask failure):
   * the agent revises the plan (a new `submit_plan`) or gives up (answers
   * without one, which fails the task). Absent or null otherwise.
   */
  planFailure?: PlanFailure | null;
  /**
   * Aborted when the execution must stop (cancelled, timed out, lost, or
   * Hephaestus shutting down): save what's needed and return quickly.
   */
  signal: AbortSignal;
  /**
   * A skill curator's tools (docs/skill-evolution.md, The extraction task),
   * for a version with the `skill_curation` capability. Absent otherwise.
   */
  curation?: CurationTools | null;
}

/** A reviewing agent's answer. */
export interface SubmittedReview {
  outcome: 'passed' | 'changes_requested';
  summary: string;
  findings: ApiTypes.AgentReviewFinding[];
}

/** What a reviewing agent looks at, and where its answer goes. */
export interface AgentReviewRequest {
  /** The other agent's last answer. */
  summary: string;
  artifacts: ApiTypes.ArtifactResponse[];
  results: ApiTypes.CriterionResult[];
  /** What the run's commits build on; null without a repository. */
  baseSha: string | null;
  /** The task's earlier reviews, oldest first. */
  earlier: ApiTypes.AgentReview[];
  /** The last one submitted counts. */
  submit(review: SubmittedReview): void;
}

export interface AgentRepository {
  /** `owner/name`. */
  fullName: string;
  /** In the sandbox. */
  path: string;
  /** The task tree's branch, checked out. */
  branch: string;
  /** What it started from: the task branch itself, or the default branch. */
  startedFrom: string;
}

/** A file the task starts from, in the sandbox. */
export interface AgentInputFile {
  path: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

/** A file the task starts from, to download (a routine's, docs/routines.md). */
export interface AgentLinkedFile {
  fileId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  /** The input artifact it is; null for an input file. */
  artifactId: string | null;
}

/** An artifact the task starts from, as the prompt shows it. */
export interface AgentInputArtifact {
  artifactId: string;
  /** The task that produced it. */
  taskId: string;
  kind: 'text' | 'json' | 'pull_request' | 'file' | 'task_plan';
  title: string;
  deliverableKey: string | null;
  /** A text, JSON or plan artifact's content, cut at 64 KiB. */
  text: string | null;
  truncated: boolean;
  /** A file's path in the sandbox. */
  path: string | null;
  fileName: string | null;
  pullRequest: {
    repository: string;
    branch: string;
    url: string | null;
  } | null;
}

export interface BranchConflict {
  /** The task tree's branch, which moved. */
  branch: string;
  /** Files with conflicts; empty when the rebase applied cleanly. */
  files: string[];
}

export interface PlanFailure {
  /** The revision asked for (1 for the first), and how many are allowed. */
  revision: number;
  maxRevisions: number;
  /** The subtask that failed, with its last execution's error and answer. */
  failed: PlanSubtask & {
    error: string | null;
    summary: string | null;
    /** What it left: its partial artifacts, shortened (newest first). */
    partialArtifacts: { kind: string; title: string; excerpt: string | null }[];
  };
  /** Every subtask of the failed plan, as it ended (in creation order). */
  subtasks: PlanSubtask[];
}

export interface PlanSubtask {
  taskId: string;
  /** The plan entry it was made from. */
  entryKey: string;
  /** The entry's group (`parentKey`), when it's part of one. */
  groupKey?: string | null;
  title: string;
  status: ApiTypes.TaskStatus;
  failureReason: ApiTypes.TaskFailureReason | null;
}

export interface FailedCheck {
  key: string;
  description: string;
  output: string;
}

/**
 * Records an artifact for the running execution (`pending` until it ends).
 * Rejects with `ArtifactRejectedError` past a limit or once it ended.
 */
export interface ArtifactSink {
  submit(artifact: NewArtifact): Promise<{ artifactId: string }>;
}

/** Commits a run pushed from outside Hephaestus, on the task's branch. */
export interface PushedCommits {
  /** `owner/name`. */
  fullName: string;
  branch: string;
  baseBranch: string;
  /** The branch's head before the run, null when it had none yet. */
  baseSha: string | null;
  headSha: string;
}

export type AgentRunResult =
  /**
   * The agent finished, with its final answer (the primary artifact unless
   * it recorded one).
   */
  | {
      outcome: 'completed';
      summary: string;
      /**
       * Commits the run pushed to the task tree's branch itself (a Claude
       * Code routine, ../docs/routines.md): the runner records them as the
       * task's `pull_request` artifact, as it does a sandbox's.
       */
      pushed?: PushedCommits;
    }
  /** The agent gave up (not an infrastructure problem: not retried). */
  | { outcome: 'failed'; error: string };

/**
 * Runs an agent version on a task (the runtime port, ../CLAUDE.md:
 * Mastra behind it later). Throwing means an infrastructure failure
 * (`RunnerFailure` says whether it's worth retrying; anything else is).
 */
export abstract class AgentRuntime {
  abstract run(input: AgentRunInput): Promise<AgentRunResult>;
}
