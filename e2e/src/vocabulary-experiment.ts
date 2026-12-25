/**
 * The vocabulary experiment (`../../episteme/CLAUDE.md`, Concepts, Does it
 * help agents) against a running Aether-os, as a person of the
 * organization:
 *
 * 1. reads an agent version (Agora) and makes four arms of it, the same
 *    version with `runtime.vocabulary` `none`, `tools`, `brief` and
 *    `glossary`, on a new agent of their own (published in turn, so the
 *    first three end deprecated, which Kriterion still evaluates, and the
 *    original agent is left alone);
 * 2. starts one Kriterion evaluation per arm on the same suite version,
 *    with repetitions, as the given service account, each capped in cost;
 * 3. waits for them, reads every result and the cost, and applies the
 *    decision rule agreed beforehand (`vocabulary/decide.ts`): vocabulary
 *    cases are those whose key starts with `E2E_VOCABULARY_CASE_PREFIX`.
 *
 * Writes the report to `E2E_REPORT` (default `vocabulary-experiment.json`)
 * and prints a summary. Pass `E2E_ARMS` (the report's `arms`) to evaluate
 * the same versions again without making new ones.
 *
 *   E2E_LOGIN=… E2E_PASSWORD=… E2E_ORGANIZATION_ID=… E2E_PROJECT_ID=… \
 *   E2E_AGENT_ID=… E2E_SUITE_ID=… E2E_SERVICE_ACCOUNT_ID=… \
 *   pnpm --filter @aether-os/e2e vocabulary-experiment
 */
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { configFrom } from './config.ts';
import { call, eventually } from './http.ts';
import { signIn } from './sign-in.ts';
import { ARMS, type Arm, type ArmRun, decide } from './vocabulary/decide.ts';

interface AgentVersion {
  id: string;
  version: number;
  status: string;
  instructions: string;
  model: unknown;
  capabilities: unknown;
  tools: unknown;
  skills: unknown;
  runtime: Record<string, unknown>;
  policySetVersionId: string | null;
}

interface Evaluation {
  id: string;
  status: 'running' | 'completed' | 'cancelled';
  /** Kriterion's `Usd`: a decimal string. */
  costUsd: string | null;
  suiteVersion: number;
}

interface Result {
  caseKey: string;
  repetition: number;
  status: string;
}

interface ArmVersion {
  arm: Arm;
  agentId: string;
  agentVersionId: string;
}

const required = (env: NodeJS.ProcessEnv, name: string) => {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
};

/** The four arms as versions of a new agent, copied from `source`. */
async function makeArms(
  agora: string,
  token: string,
  agentId: string,
  source: AgentVersion,
): Promise<ArmVersion[]> {
  const agent = await call<{ id: string }>('POST', agora, {
    token,
    body: {
      name: `Vocabulary experiment ${new Date().toISOString().slice(0, 16)}`,
      description: `The four vocabulary arms of version ${source.version} of agent ${agentId}.`,
    },
  });
  const arms: ArmVersion[] = [];
  for (const arm of ARMS) {
    const version = await call<AgentVersion>(
      'POST',
      `${agora}/${agent.id}/versions`,
      {
        token,
        body: {
          instructions: source.instructions,
          model: source.model,
          capabilities: source.capabilities,
          tools: source.tools,
          skills: source.skills,
          runtime: { ...source.runtime, vocabulary: arm },
          ...(source.policySetVersionId
            ? { policySetVersionId: source.policySetVersionId }
            : {}),
        },
      },
    );
    await call('POST', `${agora}/${agent.id}/versions/${version.id}/publish`, {
      token,
    });
    arms.push({ arm, agentId: agent.id, agentVersionId: version.id });
    console.log(`✓ ${arm}: version ${version.version} of agent ${agent.id}`);
  }
  return arms;
}

/** Runs the experiment with the configuration in `env`; resolves to the report's path. */
export async function runExperiment(env: NodeJS.ProcessEnv): Promise<string> {
  const config = configFrom(env);
  const kriterion = (env.KRITERION_URL ?? 'http://localhost:3018').replace(
    /\/+$/,
    '',
  );
  const organizationId = required(env, 'E2E_ORGANIZATION_ID');
  const projectId = required(env, 'E2E_PROJECT_ID');
  const suiteId = required(env, 'E2E_SUITE_ID');
  const serviceAccountId = required(env, 'E2E_SERVICE_ACCOUNT_ID');
  const repetitions = Number(env.E2E_REPETITIONS ?? 3);
  if (!Number.isInteger(repetitions) || repetitions < 2 || repetitions > 5) {
    throw new Error(
      'E2E_REPETITIONS must be 2 to 5: the rule needs the run-to-run spread',
    );
  }
  // Kriterion takes dollars as a decimal string (`Usd`).
  const maxCostUsd = env.E2E_MAX_COST_USD ?? '5';
  if (!/^\d{1,9}(\.\d{1,6})?$/.test(maxCostUsd)) {
    throw new Error('E2E_MAX_COST_USD must be dollars, such as 5 or 2.50');
  }
  const prefix = env.E2E_VOCABULARY_CASE_PREFIX ?? 'vocabulary.';
  const timeoutMs = Number(env.E2E_EXPERIMENT_TIMEOUT_MS ?? 60 * 60_000);
  const reportPath = env.E2E_REPORT ?? 'vocabulary-experiment.json';

  const token = await signIn({
    pistis: config.pistis,
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    login: required(env, 'E2E_LOGIN'),
    password: required(env, 'E2E_PASSWORD'),
    organizationId,
  });
  const agora = `${config.agora}/v1/organizations/${organizationId}/agents`;

  // 1. The arms: given, or made from the agent's version.
  let arms: ArmVersion[];
  if (env.E2E_ARMS) {
    arms = JSON.parse(env.E2E_ARMS) as ArmVersion[];
  } else {
    const agentId = required(env, 'E2E_AGENT_ID');
    const versions = await call<{ items: AgentVersion[] }>(
      'GET',
      `${agora}/${agentId}/versions?limit=100`,
      { token },
    );
    const source = env.E2E_AGENT_VERSION_ID
      ? versions.items.find((v) => v.id === env.E2E_AGENT_VERSION_ID)
      : versions.items.find((v) => v.status === 'published');
    if (!source) {
      throw new Error(
        'No such version, and no published one: name it with E2E_AGENT_VERSION_ID',
      );
    }
    if (source.runtime.engine === 'claude_code_routine') {
      throw new Error(
        "A routine's version takes no vocabulary: choose one that runs on Aether-os",
      );
    }
    arms = await makeArms(agora, token, agentId, source);
    // Hephaestus copies Agora's versions from its events (within a second or
    // so); a task for a version it doesn't know yet is refused.
    await new Promise((resolve) => setTimeout(resolve, 5_000));
  }

  // 2. One evaluation per arm on the same suite version.
  const evaluations = `${kriterion}/v1/organizations/${organizationId}/projects/${projectId}/evaluations`;
  let suiteVersion = env.E2E_SUITE_VERSION
    ? Number(env.E2E_SUITE_VERSION)
    : undefined;
  const started: { arm: Arm; evaluation: Evaluation }[] = [];
  for (const { arm, agentId, agentVersionId } of arms) {
    const evaluation = await call<Evaluation>('POST', evaluations, {
      token,
      headers: { 'idempotency-key': randomUUID() },
      body: {
        suiteId,
        ...(suiteVersion ? { suiteVersion } : {}),
        agentId,
        agentVersionId,
        serviceAccountId,
        repetitions,
        maxCostUsd,
      },
    });
    suiteVersion ??= evaluation.suiteVersion;
    started.push({ arm, evaluation });
    console.log(
      `✓ ${arm}: evaluation ${evaluation.id} on suite version ${suiteVersion}`,
    );
  }

  // 3. Wait, read, decide.
  const runs: ArmRun[] = [];
  const evaluationIds: Partial<Record<Arm, string>> = {};
  for (const { arm, evaluation } of started) {
    const done = await eventually(
      `the ${arm} evaluation to finish`,
      async () => {
        const now = await call<Evaluation>(
          'GET',
          `${evaluations}/${evaluation.id}`,
          { token },
        );
        return now.status === 'running' ? undefined : now;
      },
      { timeoutMs, everyMs: 15_000 },
    );
    if (done.status === 'cancelled') {
      console.warn(
        `! ${arm}: cancelled (its cost limit?); its results so far count`,
      );
    }
    const usage = await call<{ costUsd: string | null }>(
      'GET',
      `${evaluations}/${evaluation.id}/usage`,
      { token },
    ).catch(() => ({ costUsd: done.costUsd }));
    const results: Result[] = [];
    let cursor: string | null = null;
    do {
      const page: { items: Result[]; nextCursor: string | null } = await call(
        'GET',
        `${evaluations}/${evaluation.id}/results?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        { token },
      );
      results.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    runs.push({
      arm,
      results,
      costUsd: usage.costUsd === null ? null : Number(usage.costUsd),
    });
    evaluationIds[arm] = evaluation.id;
  }

  const decision = decide(runs, {
    isVocabularyCase: (key) => key.startsWith(prefix),
  });
  const pct = (n: number | null) =>
    n === null ? '—' : `${Math.round(n * 100)}%`;
  console.log(
    `\nSuite version ${suiteVersion}, ${repetitions} repetitions, vocabulary cases "${prefix}*"`,
  );
  for (const report of decision.arms) {
    const cost =
      report.costUsd === null ? '—' : `$${report.costUsd.toFixed(2)}`;
    console.log(
      `${report.arm.padEnd(9)} vocabulary ${pct(report.vocabulary.rate)} (±${pct(report.vocabulary.spread)})  control ${pct(report.control.rate)}  cost ${cost}  ${report.kept ? 'kept' : 'dropped'}: ${report.why}`,
    );
  }
  console.log(`\nRecommended: ${decision.recommended}`);
  // A run where the platform failed (no model key, the judge refused) says
  // nothing about the arms.
  const broken = runs.flatMap((r) =>
    r.results.filter(
      (result) =>
        (result as { failureReason?: string | null }).failureReason ===
        'infrastructure',
    ),
  ).length;
  if (broken > 0) {
    console.warn(
      `! ${broken} results failed for the platform's reasons (failureReason "infrastructure": a model key missing, the judge refused): the numbers above don't measure the arms. Look at one task's execution in Iris.`,
    );
  }
  await writeFile(
    reportPath,
    JSON.stringify(
      {
        suiteId,
        suiteVersion,
        repetitions,
        prefix,
        arms,
        evaluationIds,
        decision,
      },
      null,
      2,
    ),
  );
  console.log(`Report: ${reportPath}`);
  return reportPath;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runExperiment(process.env).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
