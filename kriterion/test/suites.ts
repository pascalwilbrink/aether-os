// Suites and evaluators for tests (test/suites.e2e-spec.ts, evaluations).
import type { Client } from './app.js';

export const MODEL = { provider: 'anthropic', model: 'claude-test' };

/** A case with one criterion per check given. */
export const suiteCase = (
  key: string,
  checks: Record<string, unknown>[] = [
    { type: 'artifact', primaryKind: 'text' },
  ],
) => ({
  key,
  title: `Case ${key}`,
  description: 'Explain why the build fails.',
  acceptanceCriteria: checks.map((check, index) => ({
    key: `c${index + 1}`,
    description: 'It holds.',
    check,
  })),
});

/** An evaluator with a published version: its ID and the version's. */
export async function publishedEvaluator(
  admin: Client,
  organizationId: string,
): Promise<{ evaluatorId: string; versionId: string }> {
  const base = `/v1/organizations/${organizationId}/evaluators`;
  const evaluatorId = (
    await admin.post(base).send({ name: 'Root cause' }).expect(201)
  ).body.id as string;
  const versionId = (
    await admin
      .post(`${base}/${evaluatorId}/versions`)
      .send({ rubric: 'Is the root cause explained?', model: MODEL })
      .expect(201)
  ).body.id as string;
  await admin
    .post(`${base}/${evaluatorId}/versions/${versionId}/publish`)
    .expect(200);
  return { evaluatorId, versionId };
}
