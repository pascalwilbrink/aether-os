/**
 * The whole flow against a running Aether-os (`../CLAUDE.md`):
 *
 *   a user (Pistis) → an organization, a department, a person, a team and a
 *   project in it (Polis) → an agent with a published version (Agora, its
 *   model from Pylon's catalogue) → a service account with a role in the
 *   project (Pistis, Polis) → a task (Hephaestus) the agent completes →
 *   the agent called over AG-UI with the account's API key (Pistis,
 *   Hephaestus) →
 *   an automation starting the agent on work assigned to it (Kairos) → a
 *   work item (Ergon) the agent is made responsible for → the task Kairos
 *   starts for it, finished (Hephaestus) → the work waiting for review,
 *   approved by the person, done (Ergon) → a task whose result needs
 *   approval, approved (Hephaestus) → a workflow, a task then an approval,
 *   started by hand, approved, succeeded (Kairos) → a starter kit published
 *   (Archeion), a provisioning plan for a new project, applied (Initium:
 *   Polis, Agora, Hephaestus), its setup task writing the kit's files in a
 *   sandbox before the agent runs.
 *
 * Every call goes to a service's public API with the token a person or
 * client would have, so what fails here fails for people too. Each run makes
 * its own user and organization; nothing is cleaned up.
 */
import { randomUUID } from 'node:crypto';

import { configFrom, type FlowConfig } from './config.ts';
import { ApiError, call, eventually } from './http.ts';
import {
  BUILDER_TEMPLATE,
  builderTemplate,
  KIT,
  KIT_FILES,
  kitPackage,
} from './kit.ts';
import { clientToken, signIn } from './sign-in.ts';

interface Created {
  id: string;
}
interface Page<T> {
  items: T[];
  nextCursor?: string | null;
}
interface Model {
  provider: string;
  model: string;
  kind: string;
  status: string;
}
interface Task {
  id: string;
  status: string;
  failureReason?: string | null;
  primaryArtifactId?: string | null;
  pausedFor?: unknown;
}
interface Execution {
  number: number;
  status: string;
  failureReason?: string | null;
  error?: string | null;
  summary?: string | null;
  scaffold?: { directory: string; written: string[] } | null;
}
interface PlanStep {
  key: string;
  service: string;
  type: string;
}
interface Plan {
  id: string;
  steps: PlanStep[];
  files: { path: string }[];
}
interface ApplicationStep extends PlanStep {
  status: string;
  error: { status: number; code: string; detail: string } | null;
}
interface PlanApplication {
  id: string;
  status: string;
  projectId: string | null;
  taskId: string | null;
  steps: ApplicationStep[];
}
interface Artifact {
  id: string;
  kind: string;
  status: string;
  primary: boolean;
  title: string;
}

interface WorkItem {
  id: string;
  status: string;
  version: number;
}
interface WorkExecution {
  taskId: string | null;
  status: string;
}
interface StepRun {
  id: string;
  key: string;
  type: string;
  status: string;
  taskId?: string | null;
}
interface WorkflowRun {
  id: string;
  status: string;
  currentStep?: string | null;
  failure?: { code: string; message: string; stepKey: string | null } | null;
  steps: StepRun[];
}
interface AutomationRun {
  status: string;
  taskId: string | null;
  rejection: { code: string; message: string } | null;
}

const FINISHED = new Set(['succeeded', 'failed', 'cancelled']);
/** States a task waits in for a person or a budget: the flow can't go on. */
const STUCK = new Set(['awaiting_review', 'paused']);

let stepNumber = 0;

/** Runs one step, printing what it did or why it failed. */
async function step<T>(what: string, run: () => Promise<T>): Promise<T> {
  stepNumber += 1;
  const started = Date.now();
  try {
    const result = await run();
    console.log(`✓ ${stepNumber}. ${what} (${Date.now() - started} ms)`);
    return result;
  } catch (error) {
    console.error(`✗ ${stepNumber}. ${what}`);
    throw error;
  }
}

export async function runFlow(config: FlowConfig): Promise<void> {
  const run = randomUUID().slice(0, 8);
  const login = `e2e-${run}@example.com`;
  const password = `e2e-password-${randomUUID()}`;
  const slug = (name: string) => `${name}-${run}`;

  const userId = await step(
    'Create a user with a password (Pistis, as the operator)',
    async () => {
      const operator = await clientToken(
        config.pistis,
        config.operatorClientId,
        config.operatorClientSecret,
        'platform:read platform:manage',
      );
      const user = await call<Created>('POST', `${config.pistis}/v1/users`, {
        token: operator,
        body: {
          displayName: `E2E ${run}`,
          email: login,
          password: { login, password },
        },
      });
      return user.id;
    },
  );

  const userToken = await step(
    'Sign in (Pistis, authorization code with PKCE)',
    () => signIn({ ...config, login, password }),
  );

  const organizationId = await step(
    'Create an organization (Polis)',
    async () => {
      const org = await call<Created>(
        'POST',
        `${config.polis}/v1/organizations`,
        {
          token: userToken,
          body: { name: `E2E ${run}`, slug: slug('e2e') },
        },
      );
      return org.id;
    },
  );

  // A token for the organization carries the owner role Polis just gave.
  const token = await step(
    'Sign in to the organization (Pistis, its roles from Polis)',
    () => signIn({ ...config, login, password, organizationId }),
  );
  const polis = `${config.polis}/v1/organizations/${organizationId}`;

  const departmentId = await step(
    'Create a department (Polis)',
    async () =>
      (
        await call<Created>('POST', `${polis}/departments`, {
          token,
          body: {
            name: 'Engineering',
            slug: slug('engineering'),
            description: 'Made by the end-to-end flow.',
          },
        })
      ).id,
  );

  const personId = await step(
    'Add the user as a person in the department (Polis)',
    async () => {
      try {
        return (
          await call<Created>('POST', `${polis}/persons`, {
            token,
            body: {
              name: `E2E ${run}`,
              email: login,
              departmentIds: [departmentId],
            },
          })
        ).id;
      } catch (error) {
        // Polis may have made the person already, from the user's address.
        if (!(error instanceof ApiError) || error.status !== 409) {
          throw error;
        }
        const persons = await call<Page<Created & { email: string }>>(
          'GET',
          `${polis}/persons?limit=100`,
          { token },
        );
        const person = persons.items.find((item) => item.email === login);
        if (!person) {
          throw error;
        }
        return person.id;
      }
    },
  );

  await step(
    'Create a team in the department, with the person (Polis)',
    async () => {
      const team = await call<Created>('POST', `${polis}/teams`, {
        token,
        body: {
          name: 'Platform',
          slug: slug('platform'),
          departmentIds: [departmentId],
        },
      });
      await call('POST', `${polis}/teams/${team.id}/members`, {
        token,
        body: { personId },
      });
    },
  );

  const projectId = await step(
    'Create a project in the department (Polis)',
    async () =>
      (
        await call<Created>('POST', `${polis}/projects`, {
          token,
          body: {
            name: 'Flow',
            slug: slug('flow'),
            description: 'Made by the end-to-end flow.',
            departmentId,
          },
        })
      ).id,
  );

  const model = await step(
    'Choose the agent’s model (Pylon’s catalogue)',
    async () => {
      const models = await call<Page<Model>>(
        'GET',
        `${config.pylon}/v1/models?status=active&kind=chat&limit=100`,
        { token },
      );
      const chosen = models.items.find(
        (item) =>
          (!config.modelProvider || item.provider === config.modelProvider) &&
          (!config.model || item.model === config.model),
      );
      if (!chosen) {
        throw new Error(
          `Pylon has no active chat model ${config.modelProvider || 'of any provider'} ${config.model}`.trim(),
        );
      }
      return chosen;
    },
  );

  if (config.providerKey) {
    await step(`Set the organization’s ${model.provider} key (Pylon)`, () =>
      call(
        'PUT',
        `${config.pylon}/v1/organizations/${organizationId}/model-keys/${model.provider}`,
        { token, body: { apiKey: config.providerKey } },
      ),
    );
  }

  const agentId = await step(
    `Create an agent and publish its first version on ${model.provider}/${model.model} (Agora)`,
    async () => {
      const agora = `${config.agora}/v1/organizations/${organizationId}/agents`;
      const agent = await call<Created>('POST', agora, {
        token,
        body: { name: `Writer ${run}`, description: 'Writes a short answer.' },
      });
      const version = await call<Created>(
        'POST',
        `${agora}/${agent.id}/versions`,
        {
          token,
          body: {
            instructions:
              'You answer the task in one or two sentences and submit the answer as the task’s artifact.',
            model: {
              provider: model.provider,
              model: model.model,
              maxTokens: 512,
            },
            capabilities: [],
            tools: [],
            skills: [],
            runtime: {
              provider: 'mastra',
              executionMode: 'standard',
              sandboxRequired: false,
            },
          },
        },
      );
      await call(
        'POST',
        `${agora}/${agent.id}/versions/${version.id}/publish`,
        { token },
      );
      return agent.id;
    },
  );

  const serviceAccountId = await step(
    'Create a service account, a member of the organization and an editor of the project (Pistis, Polis)',
    async () => {
      const account = await call<Created>(
        'POST',
        `${config.pistis}/v1/organizations/${organizationId}/service-accounts`,
        {
          token,
          body: { name: `Runner ${run}`, description: 'Runs the flow’s task.' },
        },
      );
      await call('POST', `${polis}/memberships`, {
        token,
        body: {
          subjectType: 'service_account',
          subject: account.id,
          roles: ['member'],
        },
      });
      await call('POST', `${polis}/projects/${projectId}/memberships`, {
        token,
        body: {
          subjectType: 'service_account',
          subject: account.id,
          role: 'editor',
        },
      });
      return account.id;
    },
  );

  const tasks = `${config.hephaestus}/v1/organizations/${organizationId}/projects/${projectId}/tasks`;
  const idempotencyKey = randomUUID();
  const created = await step(
    'Create a task for the agent (Hephaestus, once its copy of the agent is in)',
    () =>
      // Hephaestus copies Agora's agents from its events: a version just
      // published is runnable within a second or so.
      eventually(
        'Hephaestus to take the task',
        async () => {
          try {
            return await call<Task>('POST', tasks, {
              token,
              headers: { 'idempotency-key': idempotencyKey },
              body: {
                title: 'Say hello',
                description:
                  'Write one sentence greeting the people who run Aether-os.',
                expectedOutcome: 'A one-sentence greeting.',
                agentId,
                serviceAccountId,
              },
            });
          } catch (error) {
            const notYet =
              error instanceof ApiError &&
              (error.status === 404 || error.code === 'AGENT_NOT_PUBLISHED');
            if (notYet) {
              return undefined;
            }
            throw error;
          }
        },
        { timeoutMs: 30_000 },
      ),
  );

  await step('The agent picks the task up and finishes it (Hephaestus)', () =>
    finishedTask(config, token, tasks, created.id),
  );
  console.log(
    `  user ${userId}, organization ${organizationId}, project ${projectId}`,
  );
  console.log(
    `  agent ${agentId}, service account ${serviceAccountId}, task ${created.id}`,
  );

  await step(
    'Call the agent from outside with an API key limited to it (Pistis, Hephaestus)',
    () =>
      calledWithApiKey(config, token, {
        organizationId,
        projectId,
        agentId,
        serviceAccountId,
      }),
  );

  // The core promise: work assigned to an agent gets done by it.
  const kairos = `${config.kairos}/v1/organizations/${organizationId}/projects/${projectId}/automations`;
  const automationId = await step(
    'Create an automation that starts agents on work they’re made responsible for (Kairos)',
    async () =>
      (
        await call<Created>('POST', kairos, {
          token,
          body: {
            name: `Work for ${run}`,
            description: 'Made by the end-to-end flow.',
            trigger: { type: 'ergon.work-assigned', agentId },
            action: { serviceAccountId },
          },
        })
      ).id,
  );

  const ergon = `${config.ergon}/v1/organizations/${organizationId}/work-items`;
  const workItemId = await step(
    'Create a work item in the project (Ergon)',
    async () =>
      (
        await call<Created>('POST', ergon, {
          token,
          body: {
            projectId,
            type: 'task',
            status: 'todo',
            title: 'Welcome the new team',
            description:
              'Write one sentence welcoming the Platform team to Aether-os.',
            expectedOutcome: 'A one-sentence welcome.',
            needsReview: false,
          },
        })
      ).id,
  );

  await step(
    'Make the agent responsible for it (Ergon, once its copy of the agent is in)',
    () =>
      // Ergon copies Agora's agents from its events, as Hephaestus does.
      eventually(
        'Ergon to take the assignment',
        async () => {
          try {
            return await call<Created>(
              'POST',
              `${ergon}/${workItemId}/assignments`,
              {
                token,
                body: {
                  assignee: { kind: 'agent', id: agentId },
                  role: 'responsible',
                  reason: 'The end-to-end flow.',
                },
              },
            );
          } catch (error) {
            if (
              error instanceof ApiError &&
              error.code === 'UNKNOWN_ASSIGNEE'
            ) {
              return undefined;
            }
            throw error;
          }
        },
        { timeoutMs: 30_000 },
      ),
  );

  const workTaskId = await step(
    'Kairos starts the agent on the work (its automation run, a task in Hephaestus)',
    () =>
      eventually(
        'the automation to start a task',
        async () => {
          const runs = await call<Page<AutomationRun>>(
            'GET',
            `${kairos}/${automationId}/runs`,
            { token },
          );
          const latest = runs.items[0];
          if (
            latest &&
            (latest.status === 'rejected' || latest.status === 'skipped')
          ) {
            // Thrown on every try, so it's the reason given at the end.
            throw new Error(
              `The automation's run was ${latest.status}${latest.rejection ? `: ${latest.rejection.code} ${latest.rejection.message}` : ''}`,
            );
          }
          return latest?.taskId ?? undefined;
        },
        { timeoutMs: 60_000 },
      ),
  );
  console.log(
    `  automation ${automationId}, work item ${workItemId}, task ${workTaskId}`,
  );

  await step('The agent finishes the work’s task (Hephaestus)', () =>
    finishedTask(config, token, tasks, workTaskId),
  );

  const inReview = await step(
    'Ergon follows the task: the work waits for a person’s review',
    () =>
      eventually(
        'the work item to be in review',
        async () => {
          const executions = await call<Page<WorkExecution>>(
            'GET',
            `${ergon}/${workItemId}/executions`,
            { token },
          );
          if (!executions.items.some((item) => item.taskId === workTaskId)) {
            throw new Error('Ergon has no execution for the task yet');
          }
          const item = await call<WorkItem>('GET', `${ergon}/${workItemId}`, {
            token,
          });
          if (item.status === 'done' || item.status === 'cancelled') {
            throw new Error(`The work item is ${item.status}, not in review`);
          }
          return item.status === 'in_review' ? item : undefined;
        },
        { timeoutMs: 60_000 },
      ),
  );

  await step('The person approves it: the work is done (Ergon)', async () => {
    const done = await call<WorkItem>(
      'POST',
      `${ergon}/${workItemId}/transitions`,
      {
        token,
        headers: { 'if-match': `"${inReview.version}"` },
        body: { action: 'approve', reason: 'The agent’s answer is fine.' },
      },
    );
    if (done.status !== 'done') {
      throw new Error(`The work item is ${done.status} after approving it`);
    }
  });

  // A person reviews an agent's result before it's delivered (docs/tasks.md).
  const reviewKey = randomUUID();
  const reviewed = await step(
    'Create a task whose results need approval (Hephaestus)',
    () =>
      call<Task>('POST', tasks, {
        token,
        headers: { 'idempotency-key': reviewKey },
        body: {
          title: 'Draft a release note',
          description:
            'Write one sentence announcing that workflows can be edited step by step.',
          expectedOutcome: 'A one-sentence release note.',
          agentId,
          serviceAccountId,
          review: { artifactKinds: ['*'] },
        },
      }),
  );

  const draft = await step(
    'The agent finishes: its result waits for review as a draft (Hephaestus)',
    async () => {
      const task = await followedTask(config, token, tasks, reviewed.id);
      if (task.status !== 'awaiting_review') {
        throw new Error(
          `The task is ${task.status}${task.failureReason ? ` (${task.failureReason})` : ''}, not waiting for review`,
        );
      }
      const artifacts = await call<Page<Artifact & { version: number }>>(
        'GET',
        `${tasks}/${reviewed.id}/artifacts?limit=50`,
        { token },
      );
      const waiting = artifacts.items.find((item) => item.status === 'draft');
      if (!waiting) {
        throw new Error('The task waits for review but has no draft');
      }
      return waiting;
    },
  );

  await step(
    'The person approves the draft: the task succeeds (Hephaestus)',
    async () => {
      await call(
        'POST',
        `${tasks}/${reviewed.id}/artifacts/${draft.id}/approve`,
        {
          token,
          headers: { 'if-match': `"${draft.version}"` },
          body: { comment: 'Good to go.' },
        },
      );
      await finishedTask(config, token, tasks, reviewed.id);
    },
  );
  console.log(`  reviewed task ${reviewed.id}, draft ${draft.id}`);

  // A workflow: the agent's task, then a person's approval (docs/workflows.md).
  const workflows = `${config.kairos}/v1/organizations/${organizationId}/projects/${projectId}/workflows`;
  const workflowId = await step(
    'Create a workflow and publish its first version: a task, then an approval (Kairos)',
    async () => {
      const workflow = await call<Created>('POST', workflows, {
        token,
        body: {
          name: `Release ${run}`,
          description: 'Made by the end-to-end flow.',
        },
      });
      const version = await call<Created>(
        'POST',
        `${workflows}/${workflow.id}/versions`,
        {
          token,
          body: {
            definition: {
              start: 'write',
              steps: {
                write: {
                  type: 'task',
                  task: {
                    agentId,
                    title: 'Announce {{trigger.input.topic}}',
                    instructions:
                      'Write one sentence announcing {{trigger.input.topic}}.',
                  },
                  workInRepository: false,
                  next: 'approve',
                  onFailure: 'failed',
                },
                approve: {
                  type: 'approval',
                  title: 'Publish the announcement of {{trigger.input.topic}}?',
                  instructions: 'Its task is {{steps.write.taskId}}.',
                  timeout: 'P1D',
                  next: 'done',
                  onRejected: 'failed',
                },
                done: {
                  type: 'end',
                  outcome: 'succeeded',
                  message: 'Published',
                },
                failed: {
                  type: 'end',
                  outcome: 'failed',
                  message: 'Not published',
                },
              },
            },
          },
        },
      );
      await call(
        'POST',
        `${workflows}/${workflow.id}/versions/${version.id}/publish`,
        { token },
      );
      return workflow.id;
    },
  );

  const started = await step(
    'Start a run by hand, its tasks as the service account (Kairos)',
    () =>
      call<WorkflowRun>('POST', `${workflows}/${workflowId}/runs`, {
        token,
        body: { inputs: { topic: 'the step editor' }, serviceAccountId },
      }),
  );
  const runPath = `${workflows}/${workflowId}/runs/${started.id}`;

  const writeTaskId = await step(
    'The run’s task step starts a task for the agent (Kairos, Hephaestus)',
    () =>
      eventually(
        'the task step to start a task',
        async () => {
          const current = await call<WorkflowRun>('GET', runPath, { token });
          if (current.status !== 'running') {
            throw new Error(runEnded(current));
          }
          return (
            current.steps.find((item) => item.key === 'write')?.taskId ??
            undefined
          );
        },
        { timeoutMs: 60_000 },
      ),
  );

  await step('The agent finishes the run’s task (Hephaestus)', () =>
    finishedTask(config, token, tasks, writeTaskId),
  );

  const approval = await step(
    'The run moves on and waits for a person’s approval (Kairos)',
    () =>
      eventually(
        'the run to wait at its approval',
        async () => {
          const current = await call<WorkflowRun>('GET', runPath, { token });
          if (current.status !== 'running') {
            throw new Error(runEnded(current));
          }
          return current.steps.find(
            (item) => item.key === 'approve' && item.status === 'waiting',
          );
        },
        { timeoutMs: 60_000 },
      ),
  );

  await step('The person approves: the run succeeds (Kairos)', async () => {
    await call('POST', `${runPath}/steps/${approval.id}/approve`, {
      token,
      body: { comment: 'Publish it.' },
    });
    const ended = await eventually(
      'the run to end',
      async () => {
        const current = await call<WorkflowRun>('GET', runPath, { token });
        return current.status === 'running' ? undefined : current;
      },
      { timeoutMs: 30_000 },
    );
    if (ended.status !== 'succeeded') {
      throw new Error(runEnded(ended));
    }
  });
  console.log(
    `  workflow ${workflowId}, run ${started.id}, task ${writeTaskId}`,
  );

  // A new project from a starter kit (docs/archeion.md, journey 12).
  const archeion = `${config.archeion}/v1/organizations/${organizationId}`;
  const kitVersionId = await step(
    'Publish a builder agent’s template and a starter kit that uses it (Archeion)',
    async () => {
      const publish = async (
        kind: 'templates' | 'starter-kits',
        body: Record<string, unknown>,
        files: unknown[],
      ) => {
        const item = await call<Created>('POST', `${archeion}/${kind}`, {
          token,
          body,
        });
        const version = await call<Created>(
          'POST',
          `${archeion}/${kind}/${item.id}/versions`,
          { token, body: { files } },
        );
        await call(
          'POST',
          `${archeion}/${kind}/${item.id}/versions/${version.id}/publish`,
          { token },
        );
        return version.id;
      };
      await publish(
        'templates',
        { name: BUILDER_TEMPLATE, type: 'resource' },
        builderTemplate(model),
      );
      return publish('starter-kits', { name: KIT }, kitPackage());
    },
  );

  const plan = await step(
    'Plan a new project from the kit: the project, its agent, the setup task (Archeion)',
    async () => {
      const made = await call<Plan>('POST', `${archeion}/provisioning-plans`, {
        token,
        headers: { 'idempotency-key': randomUUID() },
        body: {
          source: { versionId: kitVersionId },
          parameters: { name: `Site ${run}` },
          project: {
            name: `Site ${run}`,
            slug: slug('site'),
            description: 'Made from a starter kit by the end-to-end flow.',
          },
        },
      });
      const keys = made.steps.map((item) => item.key).join(', ');
      if (keys !== 'project, builder, setup') {
        throw new Error(`The plan's steps are ${keys}`);
      }
      const paths = made.files.map((item) => item.path).sort();
      if (paths.join() !== [...KIT_FILES].sort().join()) {
        throw new Error(`The plan writes ${paths.join(', ')}`);
      }
      return made;
    },
  );

  const application = await step(
    'Apply the plan with the person’s token (Initium: Polis, Agora, Hephaestus)',
    async () => {
      const applied = await call<PlanApplication>(
        'POST',
        `${config.initium}/v1/organizations/${organizationId}/plan-applications`,
        { token, body: { planId: plan.id, serviceAccountId } },
      );
      if (
        applied.status !== 'completed' ||
        !applied.projectId ||
        !applied.taskId
      ) {
        const stopped = applied.steps.find((item) => item.error);
        throw new Error(
          `The application is ${applied.status}${stopped?.error ? ` at ${stopped.key}: ${stopped.error.code} ${stopped.error.detail}` : ''}`,
        );
      }
      const keys = applied.steps.map((item) => item.key).join(', ');
      if (keys !== 'project, access, builder, setup') {
        throw new Error(`The application's steps are ${keys}`);
      }
      return applied;
    },
  );

  const siteTasks = `${config.hephaestus}/v1/organizations/${organizationId}/projects/${application.projectId}/tasks`;
  await step(
    'The setup task writes the kit’s files in its sandbox, then its agent finishes (Hephaestus)',
    async () => {
      await finishedTask(config, token, siteTasks, application.taskId!);
      const executions = await call<Page<Execution>>(
        'GET',
        `${siteTasks}/${application.taskId}/executions`,
        { token },
      );
      const scaffold = executions.items.find((item) => item.scaffold)?.scaffold;
      const missing = KIT_FILES.filter(
        (path) => !scaffold?.written.includes(path),
      );
      if (missing.length > 0) {
        throw new Error(
          `The setup task didn't write ${missing.join(', ')}${scaffold ? ` (it wrote ${scaffold.written.join(', ')} in ${scaffold.directory})` : ''}`,
        );
      }
    },
  );
  console.log(
    `  plan ${plan.id}, application ${application.id}, project ${application.projectId}, task ${application.taskId}`,
  );

  console.log(
    '\nThe agent completed the task, the work assigned to it, a reviewed task and a workflow run; a project was made from a starter kit.',
  );
}

/**
 * An organization's own system calling an agent (../docs/agent-calls.md):
 * an API key limited to the project and the agent, exchanged at Pistis for
 * the service account's token, then one AG-UI run whose `threadId` opens
 * the session. Without a provider key the model call is refused, so the run
 * may end in `RUN_ERROR`; with one it must finish.
 */
async function calledWithApiKey(
  config: FlowConfig,
  token: string,
  ids: {
    organizationId: string;
    projectId: string;
    agentId: string;
    serviceAccountId: string;
  },
): Promise<void> {
  const key = await call<{ key: string }>(
    'POST',
    `${config.pistis}/v1/organizations/${ids.organizationId}/service-accounts/${ids.serviceAccountId}/api-keys`,
    {
      token,
      body: {
        name: 'Support desk',
        projectId: ids.projectId,
        agentIds: [ids.agentId],
      },
    },
  );
  const exchanged = await fetch(`${config.pistis}/oidc/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      client_id: 'api-key',
      subject_token: key.key,
      subject_token_type: 'urn:aether-os:token-type:api-key',
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!exchanged.ok) {
    throw new Error(
      `Pistis refused the API key: ${exchanged.status} ${await exchanged.text()}`,
    );
  }
  const { access_token: keyToken } = (await exchanged.json()) as {
    access_token: string;
  };

  const threadId = randomUUID();
  const res = await fetch(
    `${config.hephaestus}/v1/organizations/${ids.organizationId}/projects/${ids.projectId}/agents/${ids.agentId}/agui`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${keyToken}`,
        'content-type': 'application/json',
        accept: 'text/event-stream',
      },
      body: JSON.stringify({
        threadId,
        runId: randomUUID(),
        messages: [{ id: randomUUID(), role: 'user', content: 'Say hello.' }],
      }),
      signal: AbortSignal.timeout(180_000),
    },
  );
  if (!res.ok) {
    throw new Error(
      `Hephaestus refused the call: ${res.status} ${await res.text()}`,
    );
  }
  const events = (await res.text())
    .split('\n\n')
    .filter((frame) => frame.startsWith('data: '))
    .map(
      (frame) =>
        JSON.parse(frame.slice('data: '.length)) as {
          type: string;
          threadId?: string;
          code?: string;
          message?: string;
        },
    );
  if (events[0]?.type !== 'RUN_STARTED' || events[0].threadId !== threadId) {
    throw new Error(`The run didn't start on its thread: ${events[0]?.type}`);
  }
  const last = events.at(-1);
  const ended =
    last?.type === 'RUN_FINISHED' ||
    (last?.type === 'RUN_ERROR' && !config.providerKey);
  if (!ended) {
    throw new Error(
      `The run ended with ${last?.type}${last?.code ? ` ${last.code}: ${last.message}` : ''}`,
    );
  }
}

/** Why a workflow run isn't running any more, in a line. */
function runEnded(run: WorkflowRun): string {
  return `The run is ${run.status}${run.failure ? ` at ${run.failure.stepKey ?? 'its start'}: ${run.failure.code} ${run.failure.message}` : ''}`;
}

/** Follows a task until it ends or waits for a person or a budget. */
async function followedTask(
  config: FlowConfig,
  token: string,
  tasks: string,
  taskId: string,
): Promise<Task> {
  return eventually(
    'the task to finish',
    async () => {
      const task = await call<Task>('GET', `${tasks}/${taskId}`, { token });
      if (FINISHED.has(task.status) || STUCK.has(task.status)) {
        return task;
      }
      return undefined;
    },
    { timeoutMs: config.taskTimeoutMs, everyMs: 2000 },
  );
}

/**
 * Follows a task until it ends or waits for a person, prints its
 * executions and artifacts, and fails unless it succeeded with a primary
 * artifact.
 */
async function finishedTask(
  config: FlowConfig,
  token: string,
  tasks: string,
  taskId: string,
): Promise<Task> {
  const finished = await followedTask(config, token, tasks, taskId);
  const executions = await call<Page<Execution>>(
    'GET',
    `${tasks}/${taskId}/executions`,
    { token },
  );
  const artifacts = await call<Page<Artifact>>(
    'GET',
    `${tasks}/${taskId}/artifacts?limit=50`,
    { token },
  );
  for (const execution of executions.items) {
    console.log(
      `  execution ${execution.number}: ${execution.status}${execution.failureReason ? ` (${execution.failureReason})` : ''}${execution.error ? `: ${execution.error}` : ''}`,
    );
    if (execution.summary) {
      console.log(`    summary: ${execution.summary.slice(0, 300)}`);
    }
  }
  for (const artifact of artifacts.items) {
    console.log(
      `  artifact ${artifact.kind} "${artifact.title}": ${artifact.status}${artifact.primary ? ', primary' : ''}`,
    );
  }
  if (finished.status !== 'succeeded' || !finished.primaryArtifactId) {
    throw new Error(
      `The task ended ${finished.status}${finished.failureReason ? ` (${finished.failureReason})` : ''}${finished.pausedFor ? `, paused for ${JSON.stringify(finished.pausedFor)}` : ''}, not succeeded with a primary artifact`,
    );
  }
  return finished;
}

const isMain =
  process.argv[1] &&
  import.meta.url.endsWith(process.argv[1].split('/').pop()!);
if (isMain) {
  try {
    await runFlow(configFrom(process.env));
  } catch (error) {
    console.error(
      `\n${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
