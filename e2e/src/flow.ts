/**
 * The whole flow against a running Aether-os (`../CLAUDE.md`):
 *
 *   a user (Pistis) → an organization, a department, a person, a team and a
 *   project in it (Polis) → an agent with a published version (Agora, its
 *   model from Pylon's catalogue) → a service account with a role in the
 *   project (Pistis, Polis) → a task (Hephaestus) the agent completes.
 *
 * Every call goes to a service's public API with the token a person or
 * client would have, so what fails here fails for people too. Each run makes
 * its own user and organization; nothing is cleaned up.
 */
import { randomUUID } from 'node:crypto';

import { configFrom, type FlowConfig } from './config.ts';
import { ApiError, call, eventually } from './http.ts';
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
}
interface Artifact {
  id: string;
  kind: string;
  status: string;
  primary: boolean;
  title: string;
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

  const finished = await step(
    'The agent picks the task up and finishes it (Hephaestus)',
    () =>
      eventually(
        'the task to finish',
        async () => {
          const task = await call<Task>('GET', `${tasks}/${created.id}`, {
            token,
          });
          if (FINISHED.has(task.status) || STUCK.has(task.status)) {
            return task;
          }
          return undefined;
        },
        { timeoutMs: config.taskTimeoutMs, everyMs: 2000 },
      ),
  );

  const executions = await call<Page<Execution>>(
    'GET',
    `${tasks}/${created.id}/executions`,
    { token },
  );
  const artifacts = await call<Page<Artifact>>(
    'GET',
    `${tasks}/${created.id}/artifacts?limit=50`,
    { token },
  );
  console.log('');
  console.log(
    `  user ${userId}, organization ${organizationId}, project ${projectId}`,
  );
  console.log(
    `  agent ${agentId}, service account ${serviceAccountId}, task ${created.id}`,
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
  console.log('\nThe agent completed the task.');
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
