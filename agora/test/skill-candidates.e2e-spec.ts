import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox } from '@aether-os/krepis';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const skillMd = (description: string, body = '') =>
  `---\nname: code-review\ndescription: ${description}\n---\n\n# Review\n${body}`;
const files = (description: string, body = '') => [
  { path: 'SKILL.md', content: skillMd(description, body) },
];
const versionBody = (skills: object[]) => ({
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: ['chat'],
  tools: [],
  skills,
  runtime: {
    provider: 'local',
    executionMode: 'standard',
    sandboxRequired: false,
  },
});
const verdicts = (passRate: string) => ({
  cases: 12,
  passRate,
  firstRoundPassRate: 'no_clear_difference',
  meanJudgeScore: 'too_few',
  meanRounds: 'no_clear_difference',
});

/** Skill candidates by hand (../docs/skill-evolution.md, step 3). */
describe('Skill candidates (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let owner: Client;
  let member: Client;
  let org: string;

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    owner = await asMember(app, orgId, ['owner']);
    member = await asMember(app, orgId, ['member'], { sub: 'user-2' });
    org = `/v1/organizations/${orgId}`;
  });

  afterEach(async () => {
    await app.close();
  });

  /** A skill at version 1 and an agent published pinning it. */
  async function setUp(name = 'Reviewer') {
    const skill = await owner
      .post(`${org}/skills`)
      .send({ name: 'code-review', files: files('Reviews a change') })
      .catch(() => null);
    const skillId =
      skill?.status === 201
        ? skill.body.id
        : (await owner.get(`${org}/skills`).expect(200)).body.items[0].id;
    const agent = await owner
      .post(`${org}/agents`)
      .send({ name, description: 'Reviews' })
      .expect(201);
    const version = await owner
      .post(`${org}/agents/${agent.body.id}/versions`)
      .send(versionBody([{ name: 'code-review', version: '1', enabled: true }]))
      .expect(201);
    await owner
      .post(
        `${org}/agents/${agent.body.id}/versions/${version.body.id}/publish`,
      )
      .expect(200);
    return {
      skillId: skillId as string,
      agentId: agent.body.id as string,
      versionId: version.body.id as string,
    };
  }

  const kriterion = (eventType: string, payload: object) =>
    app.get(EventInbox).receive('kriterion', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: null,
      actor: { sub: 'kriterion', sub_type: 'service' },
      payload: payload as Record<string, unknown>,
    });

  const commands = async () =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message FROM outbox WHERE exchange = 'kriterion.commands' ORDER BY created_at, id`,
        )) as {
        message: { eventId: string; payload: Record<string, string> };
      }[]
    ).map((row) => row.message);

  it('keeps settings, off by default, changed by owners and admins only', async () => {
    const url = `${org}/settings/skill-evolution`;
    expect((await member.get(url).expect(200)).body).toEqual({
      enabled: false,
      projectId: null,
      serviceAccountId: null,
      bar: 'no_regression',
      repetitions: 1,
      maxEvaluationCostUsd: null,
      maxRevisions: 3,
      curatorTemplateId: null,
      extractFrom: [],
      maxExtractionsPerWeek: 3,
      strugglingBelow: 0.5,
      updatedBy: null,
      updatedAt: null,
    });
    await member.put(url).send({ enabled: false }).expect(403);
    const refused = await owner.put(url).send({ enabled: true }).expect(409);
    expect(refused.body.code).toBe('SKILL_CANDIDATE_INVALID');
    const projectId = uuidv7();
    const saved = await owner
      .put(url)
      .send({
        enabled: true,
        projectId,
        serviceAccountId: uuidv7(),
        bar: 'improvement',
        maxEvaluationCostUsd: '4',
      })
      .expect(200);
    expect(saved.body).toMatchObject({
      enabled: true,
      projectId,
      bar: 'improvement',
      updatedBy: 'user-1',
    });
  });

  it('takes a candidate unevaluated when off, and approving it publishes the version and drafts', async () => {
    const { skillId, agentId } = await setUp();
    const other = await setUp('Other reviewer');
    const proposed = await member
      .post(`${org}/skill-candidates`)
      .send({
        skillId,
        agentId,
        files: files('Reviews a change, tests first', 'Run the tests.\n'),
        rationale: 'Tests first.',
      })
      .expect(201);
    expect(proposed.body).toMatchObject({
      skillId,
      name: 'code-review',
      baseVersion: 1,
      agentId,
      status: 'ready',
      latestRevision: 1,
      revision: {
        revision: 1,
        description: 'Reviews a change, tests first',
        checks: { errors: [], warnings: [] },
        trialAgentVersionId: null,
        evaluation: {
          status: 'not_evaluated',
          reason: 'disabled',
          complete: false,
          comparisons: [],
        },
        source: { kind: 'person' },
        proposedBy: 'user-2',
        files: expect.any(Array),
      },
    });
    const id = proposed.body.id;
    const types = (await outboxEvents(app))
      .filter((event) => event.aggregateId === id)
      .map((event) => event.eventType);
    expect(types).toEqual([
      'skill-candidate.proposed',
      'skill-candidate.checked',
      'skill-candidate.evaluated',
    ]);

    await member
      .post(`${org}/skill-candidates/${id}/approve`)
      .send({})
      .expect(403);
    const unevaluated = await owner
      .post(`${org}/skill-candidates/${id}/approve`)
      .send({})
      .expect(409);
    expect(unevaluated.body.code).toBe('SKILL_CANDIDATE_UNEVALUATED');
    const approved = await owner
      .post(`${org}/skill-candidates/${id}/approve`)
      .send({ acknowledgeUnevaluated: true, comment: 'Good' })
      .expect(200);
    expect(approved.body).toMatchObject({
      status: 'approved',
      skillVersion: 2,
      revision: {
        review: {
          decision: 'approved',
          comment: 'Good',
          acknowledgeUnevaluated: true,
          decidedBy: 'user-1',
        },
      },
    });
    expect(approved.body.draftedAgentVersionIds).toHaveLength(2);

    const version = await owner
      .get(`${org}/skills/${skillId}/versions/2`)
      .expect(200);
    expect(version.body).toMatchObject({
      status: 'published',
      provenance: {
        kind: 'extracted',
        candidateId: id,
        revision: 1,
        proposedBy: 'user-2',
        acknowledgeUnevaluated: true,
        approvedBy: 'user-1',
        bar: 'no_regression',
      },
    });
    const [target, second] = approved.body.draftedAgentVersionIds as string[];
    const draft = await owner
      .get(`${org}/agents/${agentId}/versions/${target}`)
      .expect(200);
    expect(draft.body).toMatchObject({
      status: 'draft',
      skills: [{ name: 'code-review', version: '2', enabled: true }],
    });
    const otherDraft = await owner
      .get(`${org}/agents/${other.agentId}/versions/${second}`)
      .expect(200);
    expect(otherDraft.body.skills).toEqual([
      { name: 'code-review', version: '2', enabled: true },
    ]);
    const published = (await outboxEvents(app)).find(
      (event) =>
        event.eventType === 'skill-version.published' &&
        (event.payload as { version: { version: number } }).version.version ===
          2,
    );
    expect(published?.payload).toMatchObject({
      version: { provenance: { kind: 'extracted', candidateId: id } },
    });
    await owner.post(`${org}/skill-candidates/${id}/withdraw`).expect(409);
  });

  it("fails checks, and refuses what isn't a candidate", async () => {
    const { skillId, agentId } = await setUp();
    const failed = await member
      .post(`${org}/skill-candidates`)
      .send({
        skillId,
        agentId,
        files: files('Reviews', 'export API_KEY=abcdefgh12345678\n'),
        rationale: 'x',
      })
      .expect(201);
    expect(failed.body.status).toBe('check_failed');
    expect(failed.body.revision.checks.errors).toEqual([
      expect.objectContaining({ code: 'secret', path: 'SKILL.md' }),
    ]);
    const taken = await member
      .post(`${org}/skill-candidates`)
      .send({
        name: 'code-review',
        agentId,
        files: files('Reviews'),
        rationale: 'x',
      })
      .expect(201);
    expect(taken.body.revision.checks.errors[0].code).toBe('name_taken');
    const both = await member
      .post(`${org}/skill-candidates`)
      .send({
        skillId,
        name: 'code-review',
        agentId,
        files: files('Reviews'),
        rationale: 'x',
      })
      .expect(409);
    expect(both.body.code).toBe('SKILL_CANDIDATE_INVALID');
    const unpublished = await owner
      .post(`${org}/agents`)
      .send({ name: 'New', description: 'x' })
      .expect(201);
    await member
      .post(`${org}/skill-candidates`)
      .send({
        skillId,
        agentId: unpublished.body.id,
        files: files('Reviews'),
        rationale: 'x',
      })
      .expect(409);
    // A version can't pin a candidate, nor a deprecated skill version.
    const pinned = await owner
      .post(`${org}/agents/${agentId}/versions`)
      .send(
        versionBody([
          {
            name: 'code-review',
            version: '1',
            enabled: true,
            candidate: { id: failed.body.id, revision: 1 },
          },
        ]),
      )
      .expect(409);
    expect(pinned.body.code).toBe('SKILL_INVALID');
    const deprecated = await owner
      .post(`${org}/skills/${skillId}/versions/1/deprecate`)
      .expect(200);
    expect(deprecated.body).toMatchObject({
      status: 'deprecated',
      deprecatedAt: expect.any(String),
    });
    await owner
      .post(`${org}/skills/${skillId}/versions/1/deprecate`)
      .expect(200);
    const refused = await owner
      .post(`${org}/agents/${agentId}/versions`)
      .send(versionBody([{ name: 'code-review', version: '1', enabled: true }]))
      .expect(409);
    expect(refused.body.code).toBe('SKILL_INVALID');
    expect(
      (await outboxEvents(app)).filter(
        (e) => e.eventType === 'skill-version.deprecated',
      ),
    ).toHaveLength(1);
  });

  it('evaluates a candidate in Kriterion, sends it back, and settles a revision with what completed', async () => {
    const { skillId, agentId, versionId } = await setUp();
    const projectId = uuidv7();
    const serviceAccountId = uuidv7();
    await owner
      .put(`${org}/settings/skill-evolution`)
      .send({
        enabled: true,
        projectId,
        serviceAccountId,
        repetitions: 2,
        maxEvaluationCostUsd: '3',
        bar: 'improvement',
      })
      .expect(200);
    const targetSuite = uuidv7();
    const regressionSuite = uuidv7();
    expect(
      (
        await owner
          .put(`${org}/skills/${skillId}/evaluation`)
          .send({ suiteId: targetSuite })
          .expect(200)
      ).body.evaluation,
    ).toEqual({ suiteId: targetSuite });
    await owner
      .put(`${org}/agents/${agentId}/evaluation`)
      .send({ regressionSuiteId: regressionSuite })
      .expect(200);

    const proposed = await member
      .post(`${org}/skill-candidates`)
      .send({
        skillId,
        agentId,
        files: files('Reviews a change, tests first'),
        rationale: 'Tests first.',
      })
      .expect(201);
    const id = proposed.body.id;
    expect(proposed.body).toMatchObject({
      status: 'evaluating',
      revision: {
        evaluation: {
          status: 'evaluating',
          comparisons: [
            { role: 'target', suiteId: targetSuite, status: 'requested' },
            {
              role: 'regression',
              suiteId: regressionSuite,
              status: 'requested',
            },
          ],
        },
      },
    });
    const trialId = proposed.body.revision.trialAgentVersionId;
    const trial = await owner
      .get(`${org}/agents/${agentId}/versions/${trialId}`)
      .expect(200);
    expect(trial.body).toMatchObject({
      status: 'draft',
      trial: { status: 'open' },
      skills: [
        {
          name: 'code-review',
          version: '1',
          enabled: true,
          candidate: { id, revision: 1 },
        },
      ],
    });
    const publishTrial = await owner
      .post(`${org}/agents/${agentId}/versions/${trialId}/publish`)
      .expect(409);
    expect(publishTrial.body.code).toBe('SKILL_INVALID');
    const sent = await commands();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      eventType: 'evaluation-comparison.create',
      organizationId: orgId,
      projectId,
      actor: { sub: 'agora', sub_type: 'service' },
      payload: {
        suiteId: targetSuite,
        agentId,
        baselineAgentVersionId: versionId,
        candidateAgentVersionId: trialId,
        serviceAccountId,
        repetitions: 2,
        maxCostUsd: '1.5',
      },
    });
    const opened = (await outboxEvents(app)).find(
      (e) => e.eventType === 'skill-candidate.trial-opened',
    );
    expect(opened?.payload).toMatchObject({
      candidateId: id,
      revision: 1,
      trialAgentVersionId: trialId,
      files: expect.any(Array),
    });

    const comparisonIds = [uuidv7(), uuidv7()];
    const started = (key: string, comparisonId: string) =>
      kriterion('evaluation-comparison.started', {
        idempotencyKey: key,
        comparisonId,
        suiteId: targetSuite,
        suiteVersionId: uuidv7(),
        agentId,
        baselineAgentVersionId: versionId,
        candidateAgentVersionId: trialId,
        baselineEvaluationId: uuidv7(),
        candidateEvaluationId: uuidv7(),
      });
    const completed = (key: string, comparisonId: string, passRate: string) =>
      kriterion('evaluation-comparison.completed', {
        idempotencyKey: key,
        comparisonId,
        suiteId: targetSuite,
        suiteVersionId: uuidv7(),
        agentId,
        baselineAgentVersionId: versionId,
        candidateAgentVersionId: trialId,
        ...verdicts(passRate),
      });
    await started(sent[0].eventId, comparisonIds[0]);
    // Someone else's comparison changes nothing.
    await started(uuidv7(), uuidv7());
    await completed(sent[0].eventId, comparisonIds[0], 'better');
    let candidate = await member
      .get(`${org}/skill-candidates/${id}`)
      .expect(200);
    expect(candidate.body.status).toBe('evaluating');
    await completed(sent[1].eventId, comparisonIds[1], 'no_clear_difference');
    // A late `started` doesn't move a completed comparison back.
    await started(sent[1].eventId, comparisonIds[1]);
    candidate = await member.get(`${org}/skill-candidates/${id}`).expect(200);
    expect(candidate.body).toMatchObject({
      status: 'ready',
      revision: {
        evaluation: {
          status: 'evaluated',
          meetsBar: true,
          complete: true,
          comparisons: [
            {
              role: 'target',
              status: 'completed',
              comparisonId: comparisonIds[0],
              verdicts: verdicts('better'),
            },
            {
              role: 'regression',
              status: 'completed',
              comparisonId: comparisonIds[1],
            },
          ],
        },
      },
    });
    const evaluated = (await outboxEvents(app)).filter(
      (e) => e.eventType === 'skill-candidate.evaluated',
    );
    expect(evaluated).toHaveLength(1);
    expect(evaluated[0].payload).toMatchObject({
      status: 'ready',
      meetsBar: true,
      complete: true,
    });

    // Sent back: its trial closes, and a revision before then is refused.
    await member
      .post(`${org}/skill-candidates/${id}/revisions`)
      .send({ files: files('x'), rationale: 'x' })
      .expect(409);
    const back = await owner
      .post(`${org}/skill-candidates/${id}/request-changes`)
      .send({
        comments: [{ body: 'Say which tests.', path: 'SKILL.md', line: 3 }],
      })
      .expect(200);
    expect(back.body).toMatchObject({
      status: 'changes_requested',
      revision: { review: { decision: 'changes_requested' } },
    });
    expect(
      (
        await owner
          .get(`${org}/agents/${agentId}/versions/${trialId}`)
          .expect(200)
      ).body.trial.status,
    ).toBe('closed');

    const revised = await member
      .post(`${org}/skill-candidates/${id}/revisions`)
      .send({
        files: files('Reviews a change, unit tests first'),
        rationale: 'Which tests.',
      })
      .expect(201);
    expect(revised.body).toMatchObject({
      status: 'evaluating',
      latestRevision: 2,
      revision: { revision: 2 },
    });
    const again = (await commands()).slice(2);
    expect(again).toHaveLength(2);
    await kriterion('evaluation-comparison.create-rejected', {
      idempotencyKey: again[0].eventId,
      suiteId: targetSuite,
      agentId,
      candidateAgentVersionId: revised.body.revision.trialAgentVersionId,
      code: 'SUITE_ARCHIVED',
      message: 'The suite is archived.',
    });
    await completed(again[1].eventId, uuidv7(), 'no_clear_difference');
    candidate = await member.get(`${org}/skill-candidates/${id}`).expect(200);
    expect(candidate.body).toMatchObject({
      status: 'ready',
      revision: {
        evaluation: {
          complete: false,
          meetsBar: null,
          comparisons: [
            { status: 'rejected', code: 'SUITE_ARCHIVED' },
            { status: 'completed' },
          ],
        },
      },
    });
    const revisions = await member
      .get(`${org}/skill-candidates/${id}/revisions`)
      .expect(200);
    expect(
      revisions.body.items.map((r: { revision: number }) => r.revision),
    ).toEqual([2, 1]);
    expect(revisions.body.items[1].evaluation.comparisons).toHaveLength(2);
    const first = await member
      .get(`${org}/skill-candidates/${id}/revisions/1`)
      .expect(200);
    expect(first.body.files).toEqual(files('Reviews a change, tests first'));

    const rejected = await owner
      .post(`${org}/skill-candidates/${id}/reject`)
      .send({ comment: 'No.' })
      .expect(200);
    expect(rejected.body.status).toBe('rejected');
    const list = await member
      .get(`${org}/skill-candidates?status=rejected`)
      .expect(200);
    expect(list.body.items.map((c: { id: string }) => c.id)).toEqual([id]);
  });

  it('withdraws a candidate, and stops sending it back after its revisions', async () => {
    const { skillId, agentId } = await setUp();
    await owner
      .put(`${org}/settings/skill-evolution`)
      .send({ enabled: false, maxRevisions: 1 })
      .expect(200);
    const proposed = await member
      .post(`${org}/skill-candidates`)
      .send({ skillId, agentId, files: files('Reviews'), rationale: 'x' })
      .expect(201);
    const id = proposed.body.id;
    const exhausted = await owner
      .post(`${org}/skill-candidates/${id}/request-changes`)
      .send({ comments: [{ body: 'More.' }] })
      .expect(409);
    expect(exhausted.body.code).toBe('SKILL_CANDIDATE_REVISIONS_EXHAUSTED');
    expect(
      (await member.post(`${org}/skill-candidates/${id}/withdraw`).expect(200))
        .body.status,
    ).toBe('withdrawn');
    await member.post(`${org}/skill-candidates/${id}/withdraw`).expect(200);
    await owner
      .post(`${org}/skill-candidates/${id}/reject`)
      .send({})
      .expect(409);
  });
});
