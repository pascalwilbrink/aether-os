import Docker from 'dockerode';
import { Module, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  HealthRegistry,
  SecretsModule,
  sandboxLimitsOf,
  type Env,
} from '@hephaestus/core';
import { AgentsModule } from '@hephaestus/agents';
import { ArtifactsModule, ArtifactsService } from '@hephaestus/artifacts';
import { ModelGateway, ModelsModule } from '@hephaestus/models';
import { PoliciesModule, PolicyChecks } from '@hephaestus/policies';
import { SkillsModule, SkillsService } from '@hephaestus/skills';
import { ToolServersService, ToolsModule } from '@hephaestus/tools';
import { WorkspacesModule, WorkspacesService } from '@hephaestus/workspaces';
import { TasksModule, TasksService } from '@hephaestus/tasks';

import { AgentRuntime } from './agent-runtime.js';
import { EchoAgentRuntime, NoAgentRuntime } from './echo-agent-runtime.js';
import { EngineAgentRuntime } from './engine-agent-runtime.js';
import { GitHubBranches } from './github-branches.js';
import { RoutineAgentRuntime } from './routine-agent-runtime.js';
import { HttpRoutineApi, RoutineApi } from './routine-api.js';
import { RoutineCredentials } from './routine-credentials.js';
import { RoutineRunEntity } from './routine-run.entity.js';
import { RoutineInputs } from './routine-inputs.js';
import { RoutineRunsService } from './routine-runs.service.js';
import {
  RoutineCredentialsController,
  RoutineRunsController,
} from './routines.controller.js';
import { ExecutionEntity } from './execution.entity.js';
import { ExecutionEventEntity } from './execution-event.entity.js';
import { ExecutionEventsService } from './execution-events.service.js';
import { ExecutionEventsPruner } from './execution-events-pruner.js';
import { ExecutionKnowledgeEntity } from './execution-knowledge.entity.js';
import { ExecutionKnowledgeService } from './execution-knowledge.service.js';
import { KnowledgeUsedController } from './knowledge-used.controller.js';
import { agentTracing } from './agent-tracing.js';
import { MastraAgentRuntime } from './mastra-agent-runtime.js';
import { ExecutionMapper } from './execution.mapper.js';
import { ExecutionPreparer } from './execution-preparer.js';
import { AgentReviewer } from './agent-reviewer.js';
import { ExecutionReaper } from './execution-reaper.js';
import { ExecutionsController } from './executions.controller.js';
import { ExecutionHistory } from './execution-history.js';
import { ExecutionsService } from './executions.service.js';
import { DockerSandboxDriver } from './docker-sandbox-driver.js';
import { DockerSandboxesClient } from './docker-sandboxes-client.js';
import { DockerSandboxesDriver } from './docker-sandboxes-driver.js';
import { NoSandboxProvisioner } from './no-sandbox-provisioner.js';
import { Deliveries } from './deliveries.js';
import { TaskOutcomeAnnouncer } from './task-outcome-announcer.js';
import { TaskOutcomes } from './task-outcomes.js';
import { TaskOutcomesController } from './task-outcomes.controller.js';
import { Housekeeping } from './housekeeping.js';
import { PausedTasks } from './paused-tasks.js';
import { GitClient } from './git-client.js';
import { GitHubPullRequests, PullRequests } from './pull-requests.js';
import { TaskRepositoryAccess } from './task-repository-access.js';
import { PistisTaskTokens } from './pistis-task-tokens.js';
import { FileStore, LoculusFileStore, NoFileStore } from './file-store.js';
import { Judges, KriterionJudges, NoJudges } from './judges.js';
import { HttpKnowledgeBase, KnowledgeBase } from './knowledge-base.js';
import { RepositoryCheckouts } from './repository-checkouts.js';
import { SandboxFiles } from './sandbox-files.js';
import { SkillCuration } from './skill-curation.js';
import { WorkspaceSnapshots } from './workspace-snapshots.js';
import { TaskInputs } from './task-inputs.js';
import {
  ArcheionScaffoldRenderer,
  NoScaffoldRenderer,
  ScaffoldRenderer,
  TaskScaffolds,
} from './task-scaffolds.js';
import {
  HttpRepositoryTokens,
  NoRepositoryTokens,
  RepositoryTokens,
} from './repository-tokens.js';
import { RUNNER_OPTIONS, runnerOptionsFrom } from './runner.options.js';
import { SandboxDriver } from './sandbox-driver.js';
import { SandboxProvisioner } from './sandbox-provisioner.js';
import { TaskRunner } from './task-runner.js';
import { TaskTokens } from './task-tokens.js';
import { Verifier } from './verifier.js';
import {
  SANDBOX_OPTIONS,
  WorkspaceSandboxProvisioner,
  type SandboxOptions,
} from './workspace-sandbox-provisioner.js';

/**
 * The task runner (docs/tasks.md, Task lifecycle): executions, the queue
 * consumer, heartbeats and timeouts. The agent runtime, sandbox provisioner
 * and task tokens are ports, bound here from the configuration.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ExecutionEntity,
      ExecutionEventEntity,
      ExecutionKnowledgeEntity,
      RoutineRunEntity,
    ]),
    SecretsModule,
    TasksModule,
    AgentsModule,
    ModelsModule,
    PoliciesModule,
    ToolsModule,
    SkillsModule,
    WorkspacesModule,
    ArtifactsModule,
  ],
  controllers: [
    ExecutionsController,
    KnowledgeUsedController,
    RoutineCredentialsController,
    RoutineRunsController,
    TaskOutcomesController,
  ],
  providers: [
    {
      provide: RUNNER_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        runnerOptionsFrom((key) => config.get(key, { infer: true })),
    },
    {
      provide: AgentRuntime,
      inject: [
        ConfigService,
        ModelGateway,
        ToolServersService,
        SkillsService,
        FileStore,
        KnowledgeBase,
        PolicyChecks,
        RoutineAgentRuntime,
      ],
      useFactory: (
        config: ConfigService<Env, true>,
        gateway: ModelGateway,
        toolServers: ToolServersService,
        skills: SkillsService,
        files: FileStore,
        knowledge: KnowledgeBase,
        policies: PolicyChecks,
        routine: RoutineAgentRuntime,
      ) =>
        // Routine versions run on their owner's routine (docs/routines.md).
        new EngineAgentRuntime(
          standardRuntime(config, {
            gateway,
            toolServers,
            skills,
            files,
            knowledge,
            policies,
          }),
          routine,
        ),
    },
    {
      provide: RoutineApi,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new HttpRoutineApi(config.get('ROUTINES_API_URL', { infer: true })),
    },
    { provide: GitHubBranches, useFactory: () => new GitHubBranches() },
    RoutineRunsService,
    RoutineInputs,
    RoutineCredentials,
    {
      provide: RoutineAgentRuntime,
      inject: [
        ConfigService,
        RoutineRunsService,
        RoutineCredentials,
        RoutineApi,
        RepositoryTokens,
        GitHubBranches,
        PolicyChecks,
      ],
      useFactory: (
        config: ConfigService<Env, true>,
        runs: RoutineRunsService,
        credentials: RoutineCredentials,
        api: RoutineApi,
        repositoryTokens: RepositoryTokens,
        branches: GitHubBranches,
        policies: PolicyChecks,
      ) =>
        new RoutineAgentRuntime(
          runs,
          credentials,
          api,
          repositoryTokens,
          branches,
          policies,
          {
            callbackUrl:
              config.get('ROUTINES_CALLBACK_URL', { infer: true }) ?? null,
            branchPollMs: config.get('ROUTINES_BRANCH_POLL_MS', {
              infer: true,
            }),
            statePollMs: 5000,
            maxStartsPerHour: config.get('ROUTINES_MAX_STARTS_PER_HOUR', {
              infer: true,
            }),
          },
        ),
    },
    {
      provide: SANDBOX_OPTIONS,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): SandboxOptions => ({
        image: config.get('SANDBOX_IMAGE', { infer: true }),
        user: config.get('SANDBOX_USER', { infer: true }),
        cpus: config.get('SANDBOX_CPUS', { infer: true }),
        memoryMb: config.get('SANDBOX_MEMORY_MB', { infer: true }),
        pidsLimit: config.get('SANDBOX_PIDS_LIMIT', { infer: true }),
        workspaceMb: config.get('SANDBOX_WORKSPACE_MB', { infer: true }),
        limits: sandboxLimitsOf((key) => config.get(key, { infer: true })),
        allowedHosts: config.get('SANDBOX_ALLOWED_HOSTS', { infer: true }),
        lifetimeMs:
          config.get('RUNNER_PROVISIONING_TIMEOUT_MS', { infer: true }) +
          config.get('RUNNER_RUN_TIMEOUT_MS', { infer: true }),
      }),
    },
    // Connects to Docker (or Docker Sandboxes) only when used.
    {
      provide: SandboxDriver,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        config.get('SANDBOX_DRIVER', { infer: true }) === 'docker-sandboxes'
          ? dockerSandboxesDriver(config)
          : new DockerSandboxDriver(new Docker(), {
              proxyImage: config.get('SANDBOX_PROXY_IMAGE', { infer: true }),
              egressNetwork: config.get('SANDBOX_EGRESS_NETWORK', {
                infer: true,
              }),
              blockPrivateAddresses: true,
            }),
    },
    {
      provide: SandboxProvisioner,
      inject: [
        ConfigService,
        WorkspacesService,
        SandboxDriver,
        SANDBOX_OPTIONS,
      ],
      useFactory: (
        config: ConfigService<Env, true>,
        workspaces: WorkspacesService,
        driver: SandboxDriver,
        options: SandboxOptions,
      ) =>
        config.get('SANDBOX_DRIVER', { infer: true }) !== 'none'
          ? new WorkspaceSandboxProvisioner(workspaces, driver, options)
          : new NoSandboxProvisioner(),
    },
    {
      provide: TaskTokens,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new PistisTaskTokens({
          issuer: config.get('PISTIS_ISSUER', { infer: true }),
          clientId: config.get('PISTIS_CLIENT_ID', { infer: true }),
          clientSecret: config.get('PISTIS_CLIENT_SECRET', { infer: true }),
        }),
    },
    {
      provide: RepositoryTokens,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const url = config.get('PROXENOS_URL', { infer: true });
        return url ? new HttpRepositoryTokens(url) : new NoRepositoryTokens();
      },
    },
    {
      // The agents' knowledge tools, with SESHAT_URL; the
      // organization's concepts with EPISTEME_URL.
      provide: KnowledgeBase,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        return HttpKnowledgeBase.from({
          seshat: config.get('SESHAT_URL', { infer: true }),
          episteme: config.get('EPISTEME_URL', { infer: true }),
          synaxis: config.get('SYNAXIS_URL', { infer: true }),
        });
      },
    },
    {
      // Judge checks, with KRITERION_URL (kriterion/CLAUDE.md).
      provide: Judges,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const url = config.get('KRITERION_URL', { infer: true });
        return url ? new KriterionJudges(url) : new NoJudges();
      },
    },
    {
      provide: FileStore,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const url = config.get('LOCULUS_URL', { infer: true });
        return url ? new LoculusFileStore(url) : new NoFileStore();
      },
    },
    {
      // Tasks' scaffolds are rendered by Archeion (docs/archeion.md).
      provide: ScaffoldRenderer,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => {
        const url = config.get('ARCHEION_URL', { infer: true });
        return url
          ? new ArcheionScaffoldRenderer(url)
          : new NoScaffoldRenderer();
      },
    },
    {
      provide: TaskInputs,
      inject: [
        FileStore,
        ConfigService,
        TasksService,
        ScaffoldRenderer,
        SkillCuration,
        ArtifactsService,
      ],
      useFactory: (
        files: FileStore,
        config: ConfigService<Env, true>,
        tasks: TasksService,
        renderer: ScaffoldRenderer,
        curation: SkillCuration,
        artifacts: ArtifactsService,
      ) => {
        const maxBytes = config.get('TASK_FILE_MAX_BYTES', { infer: true });
        return new TaskInputs(
          files,
          maxBytes,
          tasks,
          new TaskScaffolds(renderer, files, maxBytes),
          curation,
          artifacts,
          new WorkspaceSnapshots(
            files,
            config.get('WORKSPACE_SNAPSHOT_MAX_BYTES', { infer: true }),
          ),
        );
      },
    },
    SkillCuration,
    { provide: GitClient, useFactory: () => new GitClient() },
    RepositoryCheckouts,
    { provide: PullRequests, useFactory: () => new GitHubPullRequests() },
    TaskRepositoryAccess,
    Deliveries,
    TaskOutcomes,
    TaskOutcomeAnnouncer,
    PausedTasks,
    Housekeeping,
    ExecutionMapper,
    ExecutionsService,
    ExecutionHistory,
    ExecutionEventsService,
    ExecutionEventsPruner,
    ExecutionKnowledgeService,
    ExecutionReaper,
    ExecutionPreparer,
    Verifier,
    AgentReviewer,
    TaskRunner,
  ],
  exports: [ExecutionsService, ExecutionHistory, TaskRunner],
})
export class RunnerModule {
  constructor(
    config: ConfigService<Env, true>,
    driver: SandboxDriver,
    @Optional() health?: HealthRegistry,
  ) {
    // The Docker engine, on /health (Krepis's HealthModule) when sandboxes
    // run there. Not required: only versions that need a sandbox wait.
    if (
      config.get('SANDBOX_DRIVER', { infer: true }) === 'docker' &&
      driver instanceof DockerSandboxDriver
    ) {
      health?.register({
        name: 'docker',
        required: false,
        check: () => driver.ping(),
      });
    }
    if (driver instanceof DockerSandboxesDriver) {
      health?.register({
        name: 'docker-sandboxes',
        required: false,
        check: () => driver.ping(),
      });
    }
  }
}

/**
 * Docker Sandboxes' microVMs: the local `sbx` daemon with
 * `DOCKER_SANDBOXES_SOCKET`, else Docker Cloud Sandboxes, which needs the
 * account and its access token.
 */
function dockerSandboxesDriver(
  config: ConfigService<Env, true>,
): DockerSandboxesDriver {
  const socketPath = config.get('DOCKER_SANDBOXES_SOCKET', { infer: true });
  const username = config.get('DOCKER_SANDBOXES_USERNAME', { infer: true });
  const accessToken = config.get('DOCKER_SANDBOXES_ACCESS_TOKEN', {
    infer: true,
  });
  if (!socketPath && !(username && accessToken)) {
    throw new Error(
      'SANDBOX_DRIVER=docker-sandboxes needs DOCKER_SANDBOXES_SOCKET, or DOCKER_SANDBOXES_USERNAME and DOCKER_SANDBOXES_ACCESS_TOKEN for Docker Cloud Sandboxes',
    );
  }
  return new DockerSandboxesDriver(
    new DockerSandboxesClient({
      baseUrl: socketPath
        ? 'http://localhost'
        : config.get('DOCKER_SANDBOXES_URL', { infer: true }),
      socketPath,
      credentials:
        !socketPath && username && accessToken
          ? { username, accessToken }
          : undefined,
    }),
    {
      maxLifetimeSeconds: config.get('DOCKER_SANDBOXES_MAX_LIFETIME_S', {
        infer: true,
      }),
      createTimeoutMs: config.get('RUNNER_PROVISIONING_TIMEOUT_MS', {
        infer: true,
      }),
      user: config.get('SANDBOX_USER', { infer: true }),
    },
  );
}

/** `AGENT_RUNTIME`'s runtime, for every version that isn't a routine's. */
function standardRuntime(
  config: ConfigService<Env, true>,
  {
    gateway,
    toolServers,
    skills,
    files,
    knowledge,
    policies,
  }: {
    gateway: ModelGateway;
    toolServers: ToolServersService;
    skills: SkillsService;
    files: FileStore;
    knowledge: KnowledgeBase;
    policies: PolicyChecks;
  },
): AgentRuntime {
  switch (config.get('AGENT_RUNTIME', { infer: true })) {
    case 'mastra':
      return new MastraAgentRuntime(
        gateway,
        toolServers,
        skills,
        // Mastra's spans, when Hephaestus traces (main.ts started an SDK).
        agentTracing(process.env),
        new SandboxFiles(
          files,
          config.get('TASK_FILE_MAX_BYTES', { infer: true }),
        ),
        knowledge,
        policies,
      );
    case 'echo':
      return new EchoAgentRuntime();
    default:
      return new NoAgentRuntime();
  }
}
