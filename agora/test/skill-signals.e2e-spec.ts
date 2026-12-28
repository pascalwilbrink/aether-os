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

/** Extractions started by Kriterion's signals (../docs/skill-evolution.md, step 6). */
describe('Skill signals (e2e)', () => {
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

  const turnOn = (settings: object = {}) =>
    owner
      .put(`${org}/settings/skill-evolution`)
      .send({
        enabled: true,
        projectId: learningProject,
        serviceAccountId,
        curatorTemplateId,
        ...settings,
      })
      .expect(200);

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

  const opportunity = (
    agentId: string,
    taskIds = [uuidv7(), uuidv7()],
    suiteTaskIds?: string[],
  ) =>
    kriterion('skill-opportunity.detected', {
      ...(suiteTaskIds ? { suiteTaskIds } : {}),
      opportunityId: uuidv7(),
      agentId,
      taskTemplateId: uuidv7(),
      windowStart: '2026-12-14',
      outcomes: 12,
      withoutSkill: 11,
      projectId: learningProject,
      taskIds,
    });

  const struggling = (
    agentId: string,
    skillName: string,
    hits: number,
    taskIds = [uuidv7()],
  ) =>
    kriterion('skill-version.struggling', {
      strugglingId: uuidv7(),
      skillName,
      skillVersion: '1',
      windowStart: '2026-12-14',
      firstRoundPassRate: { hits, count: 20 },
      agentId,
      projectId: learningProject,
      taskIds,
    });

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

  const kriterionCommands = async () =>
    (
      (await app
        .get(DataSource)
        .query(
          `SELECT message FROM outbox WHERE exchange = 'kriterion.commands' ORDER BY created_at, id`,
        )) as {
        message: {
          eventId: string;
          eventType: string;
          payload: Record<string, unknown>;
        };
      }[]
    ).map((row) => row.message);

  const declined = async () =>
    (await outboxEvents(app))
      .filter((event) => event.eventType === 'skill-signal.declined')
      .map((event) => event.payload as { reason: string; kind: string });

  const extractions = async () =>
    (await owner.get(`${org}/skill-extractions`).expect(200)).body.items as {
      reason: string;
      agentId: string;
      skillId: string | null;
      requestedBy: string;
      evidence: { projectId: string; taskIds: string[] };
      targetSuiteId: string | null;
    }[];

  it('starts an extraction from an opportunity only when the settings take it', async () => {
    const agentId = await publishedAgent();
    const settings = (
      await owner.get(`${org}/settings/skill-evolution`).expect(200)
    ).body;
    expect(settings).toMatchObject({
      extractFrom: [],
      maxExtractionsPerWeek: 3,
      strugglingBelow: 0.5,
    });

    // Not configured, then not taking opportunities: nothing.
    await opportunity(agentId);
    await turnOn({ extractFrom: ['struggling'] });
    await opportunity(agentId);
    expect(await commands()).toHaveLength(0);
    // Owners and admins hear why (Kerykes).
    expect(await declined()).toEqual([
      expect.objectContaining({
        kind: 'opportunity',
        reason: 'not_configured',
      }),
      expect.objectContaining({ kind: 'opportunity', reason: 'not_taken' }),
    ]);

    await turnOn({ extractFrom: ['opportunities', 'opportunities'] });
    expect(
      (await owner.get(`${org}/settings/skill-evolution`).expect(200)).body
        .extractFrom,
    ).toEqual(['opportunities']);
    const taskIds = [uuidv7(), uuidv7()];
    await opportunity(agentId, taskIds);
    const [command] = await commands();
    expect(command.projectId).toBe(learningProject);
    expect(command.payload.template).toMatchObject({
      templateId: curatorTemplateId,
      serviceAccountId,
      inputs: { agentId, skill: 'a new skill', reason: 'opportunity' },
      evidence: { taskIds },
    });
    expect(command.payload.template.inputs.notes).toContain(
      '11 of them without reading any skill',
    );
    expect(await extractions()).toEqual([
      expect.objectContaining({
        reason: 'opportunity',
        agentId,
        skillId: null,
        requestedBy: 'kriterion',
        evidence: { projectId: learningProject, taskIds },
      }),
    ]);

    // The same agent's extraction is still under way: not another.
    await opportunity(agentId);
    expect(await commands()).toHaveLength(1);
  });

  it('improves a struggling skill below the threshold, within the weekly limit', async () => {
    const skillId = (
      await owner
        .post(`${org}/skills`)
        .send({
          name: 'migrating',
          files: [
            { path: 'SKILL.md', content: skillMd('migrating', 'Migrates') },
          ],
        })
        .expect(201)
    ).body.id as string;
    const agents = [
      await publishedAgent('One'),
      await publishedAgent('Two'),
      await publishedAgent('Three'),
    ];
    await turnOn({
      extractFrom: ['struggling'],
      strugglingBelow: 0.3,
      maxExtractionsPerWeek: 2,
    });

    // 8 of 20 is above 0.3; an unknown skill isn't improved.
    await struggling(agents[0], 'migrating', 8);
    await struggling(agents[0], 'unknown', 2);
    expect(await commands()).toHaveLength(0);

    await struggling(agents[0], 'migrating', 4);
    await struggling(agents[1], 'migrating', 4);
    // The third this week is over the limit.
    await struggling(agents[2], 'migrating', 4);
    expect(await declined()).toEqual([
      expect.objectContaining({ kind: 'struggling', reason: 'weekly_limit' }),
    ]);
    const sent = await commands();
    expect(sent).toHaveLength(2);
    expect(sent[0].payload.template.inputs).toMatchObject({
      agentId: agents[0],
      skill: 'migrating',
      reason: 'struggling',
    });
    expect(sent[0].payload.template.inputs.notes).toContain(
      'not that the skill causes it',
    );
    const made = await extractions();
    expect(made.map((item) => [item.reason, item.skillId])).toEqual([
      ['struggling', skillId],
      ['struggling', skillId],
    ]);

    // A person's request isn't limited.
    await owner
      .post(`${org}/skill-extractions`)
      .send({
        projectId: learningProject,
        taskIds: [uuidv7()],
        agentId: agents[2],
      })
      .expect(201);
  });

  it('judges a new skill from an opportunity on a suite of its other tasks, and keeps it', async () => {
    const agentId = await publishedAgent();
    await turnOn({ extractFrom: ['opportunities'] });
    const evidence = [uuidv7(), uuidv7()];
    const others = [uuidv7(), uuidv7(), evidence[0]];
    await opportunity(agentId, evidence, others);

    const [suiteCommand] = await kriterionCommands();
    expect(suiteCommand).toMatchObject({
      eventType: 'suite.create-from-tasks',
      payload: {
        taskIds: others.slice(0, 2),
        exclude: evidence,
      },
    });
    const suiteId = uuidv7();
    // Someone else's answer changes nothing; Kriterion's is kept.
    await kriterion('suite.created-from-tasks', {
      idempotencyKey: uuidv7(),
      suiteId: uuidv7(),
      suiteVersionId: uuidv7(),
      version: 1,
      used: 1,
      skipped: 0,
    });
    await kriterion('suite.created-from-tasks', {
      idempotencyKey: suiteCommand.eventId,
      suiteId,
      suiteVersionId: uuidv7(),
      version: 1,
      used: 2,
      skipped: 0,
    });
    const [extraction] = await extractions();
    expect(extraction.targetSuiteId).toBe(suiteId);

    // The curator proposes a new skill: compared on that suite.
    const taskId = uuidv7();
    await hephaestus('task.created', {
      taskId,
      idempotencyKey: (extraction as unknown as { id: string }).id,
    });
    await hephaestus('skill-candidate.submitted', {
      submissionId: uuidv7(),
      taskId,
      executionId: uuidv7(),
      agentId,
      skillName: 'triage',
      candidateId: null,
      rationale: 'They all triage the same way.',
      files: [{ path: 'SKILL.md', content: skillMd('triage', 'Triages') }],
      submittedBy: serviceAccountId,
    });
    const comparison = (await kriterionCommands()).find(
      (command) => command.eventType === 'evaluation-comparison.create',
    );
    expect(comparison?.payload).toMatchObject({
      suiteId,
      heldOutTaskIds: evidence,
    });

    // Approved (Kriterion couldn't compare it): the new skill keeps the suite.
    await kriterion('evaluation-comparison.create-rejected', {
      idempotencyKey: comparison!.eventId,
      suiteId,
      agentId,
      candidateAgentVersionId: String(
        comparison!.payload.candidateAgentVersionId,
      ),
      code: 'SUITE_VERSION_INVALID',
      message: 'No cases.',
    });
    const candidateId = (await owner.get(`${org}/skill-candidates`).expect(200))
      .body.items[0].id as string;
    const approved = await owner
      .post(`${org}/skill-candidates/${candidateId}/approve`)
      .send({ acknowledgeUnevaluated: true })
      .expect(200);
    const skill = await owner
      .get(`${org}/skills/${approved.body.skillId}`)
      .expect(200);
    expect(skill.body.evaluation).toEqual({ suiteId });
  });
});
