import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox } from '@aether-os/krepis';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

const skillMd = (name: string, description: string) =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;
const versionBody = {
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities: ['chat'],
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard',
    sandboxRequired: false,
  },
};

/** The curator's extractions (../docs/skill-evolution.md, step 4). */
describe('Skill extractions (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let orgId: string;
  let owner: Client;
  let org: string;
  const learningProject = uuidv7();
  const serviceAccountId = uuidv7();
  const curatorTemplateId = uuidv7();

  beforeEach(async () => {
    ({ app, polis } = await createApp());
    orgId = polis.organization();
    owner = await asMember(app, orgId, ['owner']);
    org = `/v1/organizations/${orgId}`;
  });

  afterEach(async () => {
    await app.close();
  });

  async function publishedAgent(name = 'Triager') {
    const agent = await owner
      .post(`${org}/agents`)
      .send({ name, description: 'Triages' })
      .expect(201);
    const version = await owner
      .post(`${org}/agents/${agent.body.id}/versions`)
      .send(versionBody)
      .expect(201);
    await owner
      .post(
        `${org}/agents/${agent.body.id}/versions/${version.body.id}/publish`,
      )
      .expect(200);
    return agent.body.id as string;
  }

  const turnOn = () =>
    owner
      .put(`${org}/settings/skill-evolution`)
      .send({
        enabled: true,
        projectId: learningProject,
        serviceAccountId,
        curatorTemplateId,
      })
      .expect(200);

  const hephaestus = (eventType: string, payload: object) =>
    app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId: learningProject,
      actor: { sub: 'hephaestus', sub_type: 'service' },
      payload: payload as Record<string, unknown>,
    });

  const commands = async () =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message FROM outbox WHERE exchange = 'hephaestus.commands' ORDER BY created_at, id`,
        )) as {
        message: {
          eventId: string;
          projectId: string;
          payload: {
            template: {
              templateId: string;
              serviceAccountId: string;
              inputs: Record<string, string>;
              evidence: { taskIds: string[] };
            };
          };
        };
      }[]
    ).map((row) => row.message);

  const submitted = (taskId: string, overrides: object = {}) =>
    hephaestus('skill-candidate.submitted', {
      submissionId: uuidv7(),
      taskId,
      executionId: uuidv7(),
      agentId: uuidv7(),
      skillName: 'triage',
      candidateId: null,
      rationale: 'Three tasks failed the same way.',
      files: [{ path: 'SKILL.md', content: skillMd('triage', 'Triages') }],
      submittedBy: serviceAccountId,
      ...overrides,
    });

  it('asks Hephaestus for the curator’s task and follows it to a candidate', async () => {
    const agentId = await publishedAgent();
    const projectId = uuidv7();
    const taskIds = [uuidv7(), uuidv7()];
    const request = { projectId, taskIds: [...taskIds, taskIds[0]], agentId };

    const off = await owner
      .post(`${org}/skill-extractions`)
      .send(request)
      .expect(409);
    expect(off.body.code).toBe('SKILL_EVOLUTION_NOT_CONFIGURED');
    await turnOn();

    // Someone who can't read the evidence's project.
    const outsider = await asMember(app, orgId, ['member'], {
      sub: 'user-2',
      projectRoles: { [uuidv7()]: 'editor' },
    });
    await outsider.post(`${org}/skill-extractions`).send(request).expect(404);

    const created = await owner
      .post(`${org}/skill-extractions`)
      .send({ ...request, note: 'Focus on labels.' })
      .expect(201);
    const extraction = created.body;
    expect(extraction).toMatchObject({
      reason: 'person',
      status: 'requested',
      agentId,
      skillId: null,
      candidateId: null,
      evidence: { projectId, taskIds },
      note: 'Focus on labels.',
      taskId: null,
      failure: null,
      requestedBy: 'user-1',
    });
    const [command] = await commands();
    expect(command).toMatchObject({
      eventId: extraction.id,
      projectId: learningProject,
      payload: {
        template: {
          templateId: curatorTemplateId,
          serviceAccountId,
          inputs: {
            agentId,
            agentName: 'Triager',
            skill: 'a new skill',
            reason: 'person',
            candidateId: 'none',
            notes: 'Focus on labels.',
          },
          evidence: { taskIds },
        },
      },
    });
    expect(
      (await outboxEvents(app)).some(
        (event) =>
          event.eventType === 'skill-extraction.requested' &&
          event.aggregateId === extraction.id,
      ),
    ).toBe(true);

    const taskId = uuidv7();
    await hephaestus('task.created', {
      taskId,
      idempotencyKey: extraction.id,
    });
    const running = await owner
      .get(`${org}/skill-extractions/${extraction.id}`)
      .expect(200);
    expect(running.body).toMatchObject({ status: 'running', taskId });

    // The candidate is compared on the agent's regression suite, without
    // the cases made from the tasks it was learned from.
    const regressionSuiteId = uuidv7();
    await owner
      .put(`${org}/agents/${agentId}/evaluation`)
      .send({ regressionSuiteId })
      .expect(200);
    await submitted(taskId, { agentId });
    const [comparison] = (await app
      .get(DataSource)
      .query(
        `SELECT message FROM outbox WHERE exchange = 'kriterion.commands'`,
      )) as { message: { payload: Record<string, unknown> } }[];
    expect(comparison.message.payload).toMatchObject({
      suiteId: regressionSuiteId,
      heldOutTaskIds: taskIds,
    });
    const candidates = await owner.get(`${org}/skill-candidates`).expect(200);
    expect(candidates.body.items).toHaveLength(1);
    const candidate = candidates.body.items[0];
    expect(candidate).toMatchObject({ name: 'triage', agentId });
    const read = await owner
      .get(`${org}/skill-candidates/${candidate.id}/revisions`)
      .expect(200);
    expect(read.body.items[0]).toMatchObject({
      source: { kind: 'task', taskId },
      proposedBy: serviceAccountId,
    });

    await hephaestus('task.succeeded', { taskId, agentId });
    const done = await owner
      .get(`${org}/skill-extractions?status=succeeded`)
      .expect(200);
    expect(done.body.items).toEqual([
      expect.objectContaining({
        id: extraction.id,
        status: 'succeeded',
        candidateId: candidate.id,
      }),
    ]);
    const ended = (await outboxEvents(app)).find(
      (event) => event.eventType === 'skill-extraction.ended',
    );
    expect(ended?.payload).toEqual({
      extractionId: extraction.id,
      status: 'succeeded',
      taskId,
      candidateId: candidate.id,
      failureCode: null,
    });
  });

  it('fails a refused or failed curator’s task, withdrawing its candidate', async () => {
    const agentId = await publishedAgent();
    await turnOn();
    const ask = async () =>
      (
        await owner
          .post(`${org}/skill-extractions`)
          .send({ projectId: uuidv7(), taskIds: [uuidv7()], agentId })
          .expect(201)
      ).body.id as string;

    const refused = await ask();
    await hephaestus('task.create-rejected', {
      idempotencyKey: refused,
      automationId: null,
      code: 'TASK_EVIDENCE_INVALID',
      message: 'Evidence must be finished tasks.',
    });
    expect(
      (await owner.get(`${org}/skill-extractions/${refused}`).expect(200)).body,
    ).toMatchObject({
      status: 'failed',
      failure: {
        code: 'TASK_EVIDENCE_INVALID',
        message: 'Evidence must be finished tasks.',
      },
    });

    const failing = await ask();
    const taskId = uuidv7();
    await hephaestus('task.created', { taskId, idempotencyKey: failing });
    await submitted(taskId);
    await hephaestus('task.failed', {
      taskId,
      agentId,
      failureReason: 'verification_failed',
    });
    expect(
      (await owner.get(`${org}/skill-extractions/${failing}`).expect(200)).body,
    ).toMatchObject({
      status: 'failed',
      failure: { code: 'verification_failed' },
    });
    const candidates = await owner.get(`${org}/skill-candidates`).expect(200);
    expect(candidates.body.items).toEqual([
      expect.objectContaining({ status: 'withdrawn' }),
    ]);
  });

  it('starts a revision when changes are requested on a curator’s candidate', async () => {
    const agentId = await publishedAgent();
    await turnOn();
    const first = (
      await owner
        .post(`${org}/skill-extractions`)
        .send({ projectId: uuidv7(), taskIds: [uuidv7()], agentId })
        .expect(201)
    ).body;
    const taskId = uuidv7();
    await hephaestus('task.created', { taskId, idempotencyKey: first.id });
    await submitted(taskId);
    const [candidate] = (await owner.get(`${org}/skill-candidates`).expect(200))
      .body.items;
    // Unevaluated without suites: ready at once.
    expect(candidate.status).toBe('ready');

    await owner
      .post(`${org}/skill-candidates/${candidate.id}/request-changes`)
      .send({
        comments: [{ body: 'Say when not to triage.', path: 'SKILL.md' }],
      })
      .expect(200);
    const all = (await owner.get(`${org}/skill-extractions`).expect(200)).body
      .items;
    const revision = all.find(
      (item: { reason: string }) => item.reason === 'revision',
    );
    expect(revision).toMatchObject({
      candidateId: candidate.id,
      evidence: first.evidence,
    });
    const command = (await commands()).find(
      (message) => message.eventId === revision.id,
    )!;
    expect(command.payload.template.inputs).toMatchObject({
      reason: 'revision',
      candidateId: candidate.id,
      skill: 'triage',
    });
    expect(command.payload.template.inputs.notes).toContain(
      '- SKILL.md: Say when not to triage.',
    );

    const second = uuidv7();
    await hephaestus('task.created', {
      taskId: second,
      idempotencyKey: revision.id,
    });
    await submitted(second, {
      candidateId: candidate.id,
      rationale: 'Added when not to.',
    });
    const revised = await owner
      .get(`${org}/skill-candidates/${candidate.id}`)
      .expect(200);
    expect(revised.body).toMatchObject({ status: 'ready', latestRevision: 2 });
    await hephaestus('task.succeeded', { taskId: second, agentId });
    expect(
      (await owner.get(`${org}/skill-extractions/${revision.id}`).expect(200))
        .body.status,
    ).toBe('succeeded');
  });
});
