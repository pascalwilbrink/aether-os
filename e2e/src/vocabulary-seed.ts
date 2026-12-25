/**
 * Sets up everything the vocabulary experiment needs (`./vocabulary-experiment.ts`,
 * `../../episteme/CLAUDE.md`, Concepts), against a running Aether-os:
 *
 *   a user and an organization (Pistis, Polis), a project, the user as a
 *   person, a service account with a role in the project → the model and,
 *   with `E2E_PROVIDER_KEY`, the organization's key (Pylon) → an agent
 *   with a published version (Agora) → a fictional freight company's
 *   vocabulary, imported, reviewed and published (Episteme) → a judge
 *   (Kriterion's evaluator, published) → a suite of vocabulary and control
 *   cases (`./vocabulary/demo.ts`).
 *
 * Writes the experiment's configuration to `vocabulary-seed.env` (and the
 * IDs to `vocabulary-seed.json`) and prints how to run it; with `--run`, runs
 * it at once. The user's password is in the `.env` file: sign in to Iris or
 * Atlas with it to look at what was made. Each run makes its own user and
 * organization.
 *
 *   E2E_MODEL_PROVIDER=anthropic E2E_PROVIDER_KEY=sk-ant-… \
 *   pnpm --filter @aether-os/e2e vocabulary-seed --run
 */
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

import { configFrom } from './config.ts';
import { ApiError, call, eventually } from './http.ts';
import { clientToken, signIn } from './sign-in.ts';
import { runExperiment } from './vocabulary-experiment.ts';
import {
  CONCEPTS,
  CASES,
  RUBRIC,
  conceptsCsv,
  suiteCases,
} from './vocabulary/demo.ts';

interface Created {
  id: string;
}
interface Model {
  provider: string;
  model: string;
}
interface ImportResponse {
  created: {
    resourceId: string;
    prefLabel: string;
    unresolved?: string[] | null;
  }[];
  skipped: { source: string; detail: string }[];
}

const url = (value: string | undefined, fallback: string) =>
  (value ?? fallback).replace(/\/+$/, '');

async function step<T>(what: string, run: () => Promise<T>): Promise<T> {
  const started = Date.now();
  try {
    const result = await run();
    console.log(`✓ ${what} (${Date.now() - started} ms)`);
    return result;
  } catch (error) {
    console.error(`✗ ${what}`);
    throw error;
  }
}

async function seed(env: NodeJS.ProcessEnv) {
  const config = configFrom(env);
  const episteme = url(env.EPISTEME_URL, 'http://localhost:3014');
  const kriterion = url(env.KRITERION_URL, 'http://localhost:3018');
  const run = randomUUID().slice(0, 8);
  const login = `vocabulary-${run}@example.com`;
  const password = `vocabulary-${randomUUID()}`;

  await step('A user with a password (Pistis)', async () => {
    const operator = await clientToken(
      config.pistis,
      config.operatorClientId,
      config.operatorClientSecret,
      'platform:read platform:manage',
    );
    await call('POST', `${config.pistis}/v1/users`, {
      token: operator,
      body: {
        displayName: `Vocabulary ${run}`,
        email: login,
        password: { login, password },
      },
    });
  });
  const userToken = await signIn({ ...config, login, password });
  const organizationId = await step(
    'An organization (Polis)',
    async () =>
      (
        await call<Created>('POST', `${config.polis}/v1/organizations`, {
          token: userToken,
          body: { name: `Vocabulary demo ${run}`, slug: `vocabulary-${run}` },
        })
      ).id,
  );
  const token = await signIn({ ...config, login, password, organizationId });
  const polis = `${config.polis}/v1/organizations/${organizationId}`;

  const projectId = await step(
    'A project (Polis)',
    async () =>
      (
        await call<Created>('POST', `${polis}/projects`, {
          token,
          body: {
            name: 'Operations',
            slug: `operations-${run}`,
            description: 'The vocabulary experiment’s evaluations.',
          },
        })
      ).id,
  );

  const personId = await step('The user as a person (Polis)', async () => {
    try {
      return (
        await call<Created>('POST', `${polis}/persons`, {
          token,
          body: { name: `Vocabulary ${run}`, email: login },
        })
      ).id;
    } catch (error) {
      // Polis may have made the person already, from the user's address.
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      const persons = await call<{ items: (Created & { email: string })[] }>(
        'GET',
        `${polis}/persons?limit=100`,
        { token },
      );
      const person = persons.items.find((item) => item.email === login);
      if (!person) throw error;
      return person.id;
    }
  });

  const serviceAccountId = await step(
    'A service account with a role in the project (Pistis, Polis)',
    async () => {
      const account = await call<Created>(
        'POST',
        `${config.pistis}/v1/organizations/${organizationId}/service-accounts`,
        {
          token,
          body: {
            name: `Evaluations ${run}`,
            description: 'Runs the evaluations’ tasks.',
          },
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

  const model = await step('The model (Pylon’s catalogue)', async () => {
    const models = await call<{ items: Model[] }>(
      'GET',
      `${config.pylon}/v1/models?status=active&kind=chat&limit=100`,
      { token },
    );
    const chosen = models.items.find(
      (item) =>
        (!config.modelProvider || item.provider === config.modelProvider) &&
        (!config.model || item.model === config.model),
    );
    if (!chosen)
      throw new Error(
        'Pylon has no active chat model matching E2E_MODEL_PROVIDER / E2E_MODEL',
      );
    return chosen;
  });
  if (config.providerKey) {
    await step(`The organization’s ${model.provider} key (Pylon)`, () =>
      call(
        'PUT',
        `${config.pylon}/v1/organizations/${organizationId}/model-keys/${model.provider}`,
        {
          token,
          body: { apiKey: config.providerKey },
        },
      ),
    );
  } else {
    console.warn(
      '! No E2E_PROVIDER_KEY: the agent and the judge can’t call their model until a key is set (Atlas, Models & providers).',
    );
  }

  const agentId = await step(
    `An agent on ${model.provider}/${model.model} (Agora)`,
    async () => {
      const agora = `${config.agora}/v1/organizations/${organizationId}/agents`;
      const agent = await call<Created>('POST', agora, {
        token,
        body: {
          name: 'Operations assistant',
          description: 'Answers operations questions for the freight company.',
        },
      });
      const version = await call<Created>(
        'POST',
        `${agora}/${agent.id}/versions`,
        {
          token,
          body: {
            instructions:
              'You are the operations assistant of a freight company. Answer the task briefly and precisely, then submit your answer with submit_artifact as the task’s primary artifact.',
            model: {
              provider: model.provider,
              model: model.model,
              maxTokens: 1024,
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

  // Episteme copies Polis's persons from its events: the new person can be
  // a steward within a second or so.
  const imported = await step(
    `The vocabulary: ${CONCEPTS.length} concepts imported (Episteme)`,
    () =>
      eventually(
        'Episteme to know the person',
        async () => {
          try {
            return await call<ImportResponse>(
              'POST',
              `${episteme}/v1/organizations/${organizationId}/concepts/imports`,
              {
                token,
                body: {
                  format: 'csv',
                  content: conceptsCsv(),
                  stewards: [{ personId, role: 'owner' }],
                  tags: ['demo'],
                },
              },
            );
          } catch (error) {
            if (error instanceof ApiError && error.code === 'UNKNOWN_PERSON')
              return undefined;
            throw error;
          }
        },
        { timeoutMs: 30_000 },
      ),
  );
  if (
    imported.skipped.length > 0 ||
    imported.created.some((c) => c.unresolved?.length)
  ) {
    throw new Error(
      `The import skipped or left something unresolved: ${JSON.stringify(imported)}`,
    );
  }

  await step(
    'Each concept submitted, approved and published (Episteme)',
    async () => {
      const resources = `${episteme}/v1/organizations/${organizationId}/knowledge/resources`;
      for (const { resourceId } of imported.created) {
        const resource = await call<{ openVersion: { id: string } | null }>(
          'GET',
          `${resources}/${resourceId}`,
          { token },
        );
        if (!resource.openVersion)
          throw new Error(`Concept ${resourceId} has no draft`);
        const version = `${resources}/${resourceId}/versions/${resource.openVersion.id}`;
        await call('POST', `${version}/submit`, { token, body: {} });
        await call('POST', `${version}/decisions`, {
          token,
          body: { decision: 'approve' },
        });
        await call('POST', `${version}/publish`, { token, body: {} });
      }
    },
  );

  const evaluators = `${kriterion}/v1/organizations/${organizationId}/evaluators`;
  const evaluatorId = await step('A judge, published (Kriterion)', async () => {
    const evaluator = await call<Created>('POST', evaluators, {
      token,
      body: {
        name: 'Answer judge',
        description:
          'Checks an answer against the criterion’s stated answer and rule.',
      },
    });
    const version = await call<Created>(
      'POST',
      `${evaluators}/${evaluator.id}/versions`,
      {
        token,
        body: {
          rubric: RUBRIC,
          model: {
            provider: model.provider,
            model: model.model,
            maxTokens: 1000,
          },
          passThreshold: 0.75,
        },
      },
    );
    await call(
      'POST',
      `${evaluators}/${evaluator.id}/versions/${version.id}/publish`,
      { token },
    );
    return evaluator.id;
  });

  const suites = `${kriterion}/v1/organizations/${organizationId}/suites`;
  const suiteId = await step(
    `A suite of ${CASES.length} cases (Kriterion)`,
    async () => {
      const suite = await call<Created>('POST', suites, {
        token,
        body: {
          name: 'Freight vocabulary',
          description:
            'Vocabulary cases (vocabulary.*) and control cases (control.*).',
        },
      });
      await call('POST', `${suites}/${suite.id}/versions`, {
        token,
        body: { cases: suiteCases(evaluatorId) },
      });
      return suite.id;
    },
  );

  const experiment: Record<string, string> = {
    E2E_LOGIN: login,
    E2E_PASSWORD: password,
    E2E_ORGANIZATION_ID: organizationId,
    E2E_PROJECT_ID: projectId,
    E2E_AGENT_ID: agentId,
    E2E_SUITE_ID: suiteId,
    E2E_SERVICE_ACCOUNT_ID: serviceAccountId,
    E2E_VOCABULARY_CASE_PREFIX: 'vocabulary.',
    E2E_MODEL_PROVIDER: model.provider,
    E2E_MODEL: model.model,
  };
  await writeFile(
    'vocabulary-seed.env',
    `${Object.entries(experiment)
      .map(([name, value]) => `${name}=${value}`)
      .join('\n')}\n`,
    { mode: 0o600 },
  );
  await writeFile(
    'vocabulary-seed.json',
    JSON.stringify(
      { ...experiment, E2E_PASSWORD: undefined, evaluatorId, personId },
      null,
      2,
    ),
  );
  console.log(
    `\nSign in to Iris or Atlas as ${login} (the password is in vocabulary-seed.env).`,
  );
  return experiment;
}

const experiment = await seed(process.env).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
if (process.argv.includes('--run')) {
  await runExperiment({ ...process.env, ...experiment }).catch(
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    },
  );
} else {
  console.log(
    'Run the experiment with:\n  set -a; . ./vocabulary-seed.env; set +a; pnpm vocabulary-experiment',
  );
}
