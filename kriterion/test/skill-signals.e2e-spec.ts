import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { SignalMonitor, TaskOutcomeEntity } from '@kriterion/outcomes';

import { asMember, createApp } from './app.js';
import { outboxEvents } from './outbox.js';

const DAY = 86_400_000;

/**
 * Skill signals (docs/skill-evolution.md, Signals) and quality per skill
 * version. Outcomes are written as rows: folding them from events is
 * `outcomes.e2e-spec.ts`'s.
 */
describe('Skill signals (e2e)', () => {
  let app: INestApplication<App>;
  let organizationId: string;
  let projectId: string;
  let otherProjectId: string;

  beforeEach(async () => {
    organizationId = uuidv7();
    projectId = uuidv7();
    otherProjectId = uuidv7();
    ({ app } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  let minute = 0;
  /** A finished outcome, a little later than the one before. */
  async function outcome(
    fields: Partial<TaskOutcomeEntity> & { agentId: string },
  ): Promise<string> {
    const taskId = uuidv7();
    minute += 1;
    const finishedAt = new Date(Date.now() - 3 * DAY + minute * 60_000);
    await app
      .get(DataSource)
      .getRepository(TaskOutcomeEntity)
      .insert({
        taskId,
        organizationId,
        projectId,
        agentVersionId: uuidv7(),
        origin: 'person',
        status: 'succeeded',
        createdAt: new Date(finishedAt.getTime() - 60_000),
        finishedAt,
        firstRoundPassed: true,
        verificationRounds: 1,
        checked: true,
        skills: [],
        updatedAt: new Date(),
        ...fields,
      });
    return taskId;
  }

  const announced = async (eventType: string) =>
    (await outboxEvents(app)).filter(
      (event) =>
        event.eventType === eventType &&
        event.organizationId === organizationId,
    );

  it('finds an opportunity once: work from a template going well, mostly without a skill', async () => {
    const agentId = uuidv7();
    const templateId = uuidv7();
    const best = await outcome({
      agentId,
      taskTemplateId: templateId,
      judgeScore: 0.99,
    });
    const without = [best];
    for (let index = 0; index < 10; index += 1) {
      without.push(
        await outcome({
          agentId,
          taskTemplateId: templateId,
          projectId: index < 2 ? otherProjectId : projectId,
        }),
      );
    }
    // Reading a skill, sent back, rated bad, failing the first round, or an
    // evaluation's: not counted, or not evidence.
    await outcome({
      agentId,
      taskTemplateId: templateId,
      skills: [{ name: 'deploying', version: '1' }],
    });
    await outcome({
      agentId,
      taskTemplateId: templateId,
      review: 'approved_after_changes',
    });
    await outcome({ agentId, taskTemplateId: templateId, feedbackBad: 1 });
    await outcome({
      agentId,
      taskTemplateId: templateId,
      firstRoundPassed: false,
    });
    await outcome({
      agentId,
      taskTemplateId: templateId,
      origin: 'evaluation',
    });
    // Another agent with too few.
    const fewId = uuidv7();
    for (let index = 0; index < 9; index += 1) {
      await outcome({ agentId: fewId, taskTemplateId: templateId });
    }

    const monitor = app.get(SignalMonitor);
    const since = new Date(Date.now() - 10 * DAY);
    expect(await monitor.tick(new Date(), since)).toBe(1);
    // Again, or on another instance: nothing new in the same window.
    expect(await monitor.tick(new Date(), since)).toBe(0);

    const events = await announced('skill-opportunity.detected');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      projectId: null,
      payload: {
        agentId,
        taskTemplateId: templateId,
        outcomes: 12,
        withoutSkill: 11,
        projectId,
      },
    });
    const { taskIds, suiteTaskIds } = events[0].payload as {
      taskIds: string[];
      suiteTaskIds: string[];
    };
    expect(taskIds).toHaveLength(10);
    expect(taskIds[0]).toBe(best);
    expect(taskIds.every((id) => without.includes(id))).toBe(true);
    // The agent's other finished work from the template, however it went;
    // never the evidence, nor an evaluation's.
    expect(suiteTaskIds).toHaveLength(without.length - 10 + 4);
    expect(suiteTaskIds.some((id) => taskIds.includes(id))).toBe(false);
  });

  it('finds a struggling skill version once, with the agent failing most and its tasks', async () => {
    const most = uuidv7();
    const fewer = uuidv7();
    const read = [{ name: 'migrating', version: '2' }];
    const mostFailures = [];
    for (let index = 0; index < 12; index += 1) {
      mostFailures.push(
        await outcome({
          agentId: most,
          skills: read,
          status: 'failed',
          failureReason: 'verification_failed',
          firstRoundPassed: false,
        }),
      );
    }
    for (let index = 0; index < 4; index += 1) {
      await outcome({ agentId: fewer, skills: read, firstRoundPassed: false });
    }
    for (let index = 0; index < 6; index += 1) {
      await outcome({ agentId: fewer, skills: read });
    }
    // Its earlier version does well; unverified outcomes don't count.
    for (let index = 0; index < 20; index += 1) {
      await outcome({
        agentId: fewer,
        skills: [{ name: 'migrating', version: '1' }],
        firstRoundPassed: index < 4 ? false : true,
      });
    }
    await outcome({ agentId: most, skills: read, firstRoundPassed: null });

    const monitor = app.get(SignalMonitor);
    const since = new Date(Date.now() - 10 * DAY);
    expect(await monitor.tick(new Date(), since)).toBe(1);
    expect(await monitor.tick(new Date(), since)).toBe(0);

    const events = await announced('skill-version.struggling');
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({
      skillName: 'migrating',
      skillVersion: '2',
      firstRoundPassRate: { hits: 6, count: 22 },
      agentId: most,
      projectId,
    });
    const { taskIds } = events[0].payload as { taskIds: string[] };
    expect([...taskIds].sort()).toEqual([...mostFailures].sort());
  });

  it("summarizes a skill's versions beside its agent versions' outcomes without it", async () => {
    const agentId = uuidv7();
    const version = uuidv7();
    const otherVersion = uuidv7();
    for (let index = 0; index < 4; index += 1) {
      await outcome({
        agentId,
        agentVersionId: version,
        skills: [{ name: 'deploying', version: '2' }],
      });
    }
    await outcome({
      agentId,
      agentVersionId: version,
      skills: [
        { name: 'deploying', version: '1' },
        { name: 'testing', version: '1' },
      ],
      status: 'failed',
    });
    // The same agent version without it, and another version never reading it.
    await outcome({ agentId, agentVersionId: version, status: 'failed' });
    await outcome({ agentId, agentVersionId: version });
    await outcome({ agentId, agentVersionId: otherVersion });

    const admin = await asMember(app, organizationId, ['admin']);
    const summary = `/v1/organizations/${organizationId}/agent-outcomes/summary`;
    const bySkill = (
      await admin
        .get(`${summary}?groupBy=skill_version&skill=deploying`)
        .expect(200)
    ).body;
    const counts = Object.fromEntries(
      bySkill.groups.map(
        (group: {
          key: string | null;
          measures: { outcomes: number; succeeded: number };
        }) => [
          String(group.key),
          [group.measures.outcomes, group.measures.succeeded],
        ],
      ),
    );
    expect(counts).toEqual({
      'deploying@2': [4, 4],
      'deploying@1': [1, 0],
      null: [2, 1],
    });

    // Every skill version read, and the outcomes reading none.
    const all = (
      await admin.get(`${summary}?groupBy=skill_version`).expect(200)
    ).body;
    expect(
      new Set(all.groups.map((group: { key: string | null }) => group.key)),
    ).toEqual(new Set(['deploying@1', 'deploying@2', 'testing@1', null]));

    // Only the outcomes that read it, ungrouped.
    const reading = (await admin.get(`${summary}?skill=deploying`).expect(200))
      .body;
    expect(reading.groups[0].measures.outcomes).toBe(5);
  });
});
