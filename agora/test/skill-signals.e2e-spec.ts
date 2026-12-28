import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox } from '@aether-os/krepis';

import { asMember, createApp, type Client } from './app.js';
import type { FakePolis } from './fake-polis.js';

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

  const opportunity = (agentId: string, taskIds = [uuidv7(), uuidv7()]) =>
    kriterion('skill-opportunity.detected', {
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

  const extractions = async () =>
    (await owner.get(`${org}/skill-extractions`).expect(200)).body.items as {
      reason: string;
      agentId: string;
      skillId: string | null;
      requestedBy: string;
      evidence: { projectId: string; taskIds: string[] };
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
});
