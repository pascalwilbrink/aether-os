import { setTimeout as sleep } from 'node:timers/promises';

import { zRoutineReport, type ApiTypes } from '@hephaestus/core';
import {
  PolicyChecks,
  policyFailureOf,
  type ApsPolicyProcessor,
} from '@hephaestus/policies';

import {
  AgentRuntime,
  type AgentRunInput,
  type AgentRunResult,
} from './agent-runtime.js';
import { GitHubBranches, type GitHubRepository } from './github-branches.js';
import { policyActivity } from './mastra-agent-runtime.js';
import { RepositoryTokens } from './repository-tokens.js';
import {
  RoutineApi,
  RoutineRateLimitedError,
  type StartedRoutine,
} from './routine-api.js';
import { RoutineCredentials } from './routine-credentials.js';
import { RESULT_FILE, routineText } from './routine-prompt.js';
import { RoutineRunsService } from './routine-runs.service.js';
import { RunnerFailure } from './runner.errors.js';

export interface RoutineRuntimeOptions {
  /** Hephaestus's public URL for reports; null: only through the branch. */
  callbackUrl: string | null;
  /** How often the task's branch is looked at for the result file. */
  branchPollMs: number;
  /** How often the run's own row is read for a report. */
  statePollMs: number;
  /** Starts of one routine an hour (Anthropic's limit is 30). */
  maxStartsPerHour: number;
}

const HOUR_MS = 60 * 60 * 1000;

/**
 * Runs a task on its agent's Claude Code routine (../docs/routines.md): the
 * owner's token, a run recorded before it's started (never started twice),
 * the payload with the brief and how to report, then waiting for the report
 * (its callback, or the result file on the task's branch) until the
 * execution's signal stops it. Its commits, already on the task tree's
 * branch, come back as `pushed`; its artifacts go through the sink.
 */
export class RoutineAgentRuntime extends AgentRuntime {
  constructor(
    private readonly runs: RoutineRunsService,
    private readonly credentials: RoutineCredentials,
    private readonly api: RoutineApi,
    private readonly repositoryTokens: RepositoryTokens,
    private readonly branches: GitHubBranches,
    private readonly policies: PolicyChecks,
    private readonly options: RoutineRuntimeOptions,
  ) {
    super();
  }

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const { task, agentVersion, signal } = input;
    const routine = agentVersion.runtime.routine;
    if (agentVersion.runtime.engine !== 'routine' || !routine) {
      throw new RunnerFailure(
        `Agent version ${agentVersion.id} has no routine`,
        'infrastructure',
        false,
      );
    }
    if (input.review) {
      throw new RunnerFailure(
        "A routine doesn't review other agents' work",
        'infrastructure',
        false,
      );
    }
    if (!task.repository && !this.options.callbackUrl) {
      throw new RunnerFailure(
        "A routine reports through the task's branch or Hephaestus's public URL (ROUTINES_CALLBACK_URL): this task has no repository and Hephaestus no public URL",
        'infrastructure',
        false,
      );
    }
    const linkedFiles = input.linkedFiles ?? [];
    if (linkedFiles.length > 0 && !this.options.callbackUrl) {
      throw new RunnerFailure(
        "A routine downloads the task's files from Hephaestus's public URL (ROUTINES_CALLBACK_URL), and Hephaestus has none",
        'infrastructure',
        false,
      );
    }
    // APS on what's sent and what comes back (docs/policies.md); the tool
    // calls inside the session are Claude Code's, under the routine's own
    // permissions.
    const policy = this.policies.processorFor(
      {
        kind: 'task',
        organizationId: task.organizationId,
        projectId: task.projectId,
        agentId: agentVersion.agentId,
        agentVersionId: agentVersion.id,
        policySetVersionId: agentVersion.policySetVersionId ?? null,
        sessionId: input.executionId,
        taskId: task.id,
        topLevelTaskId: task.topLevelTaskId,
        executionId: input.executionId,
        engine: 'routine',
      },
      (record) => input.activity?.log(policyActivity(record), 'warn'),
    );
    const token = await this.credentials.tokenFor(
      routine.ownerUserId,
      routine.routineId,
    );
    const repository = task.repository ? await this.repository(input) : null;
    const branch = `aether/${task.topLevelTaskId}`;
    const baseSha = repository
      ? await this.branches.head(repository.github, branch)
      : null;

    await this.underHourlyLimit(routine.routineId, signal);
    const run = await this.runs.begin({
      organizationId: task.organizationId,
      taskId: task.id,
      executionId: input.executionId,
      routineId: routine.routineId,
      baseSha,
      inputFileIds: linkedFiles.map((file) => file.fileId),
    });
    let text: string;
    try {
      text = routineText(
        task,
        input.context ?? [],
        {
          failedChecks: input.failedChecks,
          findings: input.findings ?? [],
          revisions: input.revisions,
        },
        {
          repository: repository && {
            fullName: repository.github.fullName,
            branch,
            baseBranch: repository.defaultBranch,
          },
          callback: this.options.callbackUrl
            ? {
                url: new URL(
                  `v1/routine-runs/${run.id}/report`,
                  withSlash(this.options.callbackUrl),
                ).toString(),
                token: run.reportToken,
              }
            : null,
        },
        {
          artifacts: input.inputArtifacts ?? [],
          files: linkedFiles.map((file) => ({
            ...file,
            url: new URL(
              `v1/routine-runs/${run.id}/inputs/${file.fileId}`,
              withSlash(this.options.callbackUrl!),
            ).toString(),
          })),
        },
      );
    } catch (error) {
      await this.runs.close(run.id, 'failed');
      throw new RunnerFailure(
        error instanceof Error ? error.message : String(error),
        'infrastructure',
        false,
      );
    }
    if (policy) {
      try {
        text = await policy.checkSent(text);
      } catch (error) {
        await this.runs.close(run.id, 'failed');
        throw policyFailure(error);
      }
    }

    const session = await this.start(
      run.id,
      routine.routineId,
      token,
      text,
      signal,
    );
    input.activity?.log(
      `Claude Code routine started (round ${run.round}): ${session.sessionUrl}`,
    );

    const report = await this.awaitReport(run.id, repository, branch, input);
    if (policy) {
      await checkReport(policy, report);
    }
    for (const artifact of report.artifacts ?? []) {
      await input.artifacts.submit(artifactOf(artifact));
    }
    if (report.outcome === 'failed') {
      return { outcome: 'failed', error: report.summary };
    }
    const headSha = repository
      ? await this.branches.head(repository.github, branch)
      : null;
    return {
      outcome: 'completed',
      summary: report.summary,
      ...(repository && headSha && headSha !== baseSha
        ? {
            pushed: {
              fullName: repository.github.fullName,
              branch,
              baseBranch: repository.defaultBranch,
              baseSha,
              headSha,
            },
          }
        : {}),
    };
  }

  private async repository(
    input: AgentRunInput,
  ): Promise<{ github: GitHubRepository; defaultBranch: string }> {
    const credentials = await this.repositoryTokens.issue(
      input.task,
      input.token,
      'write',
    );
    return {
      github: {
        apiUrl: credentials.apiUrl,
        token: credentials.token,
        fullName: credentials.fullName,
      },
      defaultBranch: credentials.defaultBranch,
    };
  }

  /** Waits while the routine was started its hourly limit's worth of times. */
  private async underHourlyLimit(
    routineId: string,
    signal: AbortSignal,
  ): Promise<void> {
    while (
      (await this.runs.startsSince(
        routineId,
        new Date(Date.now() - HOUR_MS),
      )) >= this.options.maxStartsPerHour
    ) {
      await sleep(60_000, undefined, { signal });
    }
  }

  /** Starts it; Anthropic's `429` waits and tries again (nothing was started). */
  private async start(
    runId: string,
    routineId: string,
    token: string,
    text: string,
    signal: AbortSignal,
  ): Promise<StartedRoutine> {
    for (;;) {
      try {
        const session = await this.api.fire(routineId, token, text);
        await this.runs.started(runId, session);
        return session;
      } catch (error) {
        if (error instanceof RoutineRateLimitedError) {
          await sleep(error.retryAfterMs, undefined, { signal }).catch(
            async (stopped: unknown) => {
              await this.runs.close(runId, 'cancelled');
              throw stopped;
            },
          );
          continue;
        }
        await this.runs.close(runId, 'failed');
        throw error;
      }
    }
  }

  /**
   * The run's report: from its row (the callback), or the result file on
   * the task's branch, which is then removed. Stopping the execution closes
   * the run, so a late report is refused.
   */
  private async awaitReport(
    runId: string,
    repository: { github: GitHubRepository } | null,
    branch: string,
    { signal }: AgentRunInput,
  ): Promise<ApiTypes.RoutineReport> {
    let nextBranchCheck = Date.now() + this.options.branchPollMs;
    try {
      for (;;) {
        const state = await this.runs.state(runId);
        if (state.report) {
          return state.report;
        }
        if (state.status !== 'running' && state.status !== 'starting') {
          throw new RunnerFailure(
            `The routine's run ended without a report (${state.status})`,
            'infrastructure',
            false,
          );
        }
        if (repository && Date.now() >= nextBranchCheck) {
          nextBranchCheck = Date.now() + this.options.branchPollMs;
          const found = await this.reportOnBranch(repository.github, branch);
          if (found && (await this.runs.reportFromBranch(runId, found))) {
            return found;
          }
        }
        await sleep(this.options.statePollMs, undefined, { signal });
      }
    } catch (error) {
      if (signal.aborted) {
        await this.runs.close(runId, 'cancelled');
      }
      throw error;
    }
  }

  private async reportOnBranch(
    github: GitHubRepository,
    branch: string,
  ): Promise<ApiTypes.RoutineReport | null> {
    const file = await this.branches.read(github, branch, RESULT_FILE);
    if (!file) {
      return null;
    }
    let report: ApiTypes.RoutineReport;
    try {
      report = zRoutineReport.parse(JSON.parse(file.content));
    } catch {
      report = {
        outcome: 'failed',
        summary: `The routine's ${RESULT_FILE} isn't a report Aether-os can read`,
      };
    }
    // Not part of the work: it goes before the pull request is opened.
    await this.branches.remove(
      github,
      branch,
      RESULT_FILE,
      file.sha,
      "Remove the routine's report (Aether-os)",
    );
    return report;
  }
}

/** The report through APS's output point: a denial fails the task. */
async function checkReport(
  policy: ApsPolicyProcessor,
  report: ApiTypes.RoutineReport,
): Promise<void> {
  try {
    await policy.checkReceived([
      { content: report.summary },
      ...(report.artifacts ?? []).map((artifact) => ({
        content: artifact.content,
        artifact: { title: artifact.title, kind: artifact.kind },
      })),
    ]);
  } catch (error) {
    throw policyFailure(error);
  }
}

/** APS's errors as the runner's: a denial for good, a failed evaluation retried. */
function policyFailure(error: unknown): unknown {
  const failure = policyFailureOf(error);
  if (!failure) return error;
  return failure.kind === 'denied'
    ? new RunnerFailure(failure.message, 'policy_denied', false)
    : new RunnerFailure(failure.message, 'infrastructure');
}

function artifactOf(artifact: ApiTypes.RoutineReportArtifact) {
  const base = {
    title: artifact.title,
    ...(artifact.primary ? { primary: true } : {}),
  };
  if (artifact.kind === 'json') {
    try {
      return {
        ...base,
        kind: 'json' as const,
        content: JSON.parse(artifact.content) as unknown,
      };
    } catch {
      // Not JSON after all: kept as the text it is.
    }
  }
  return {
    ...base,
    kind: 'text' as const,
    format:
      artifact.format === 'plain' ? ('plain' as const) : ('markdown' as const),
    content: artifact.content,
  };
}

function withSlash(url: string): string {
  return url.endsWith('/') ? url : `${url}/`;
}
