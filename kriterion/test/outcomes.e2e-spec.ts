import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@aether-os/krepis';

import {
  OutcomeCostCollector,
  OutcomePruner,
  RegressionMonitor,
} from '@kriterion/outcomes';

import { asMember, createApp, type Client } from './app.js';
import type { FakeUsage } from './fake-usage.js';
import { outboxEvents } from './outbox.js';

const DAY = 86_400_000;

describe('Agent outcomes (e2e)', () => {
  let app: INestApplication<App>;
  let admin: Client;
  // Each test its own organization: tables aren't emptied between tests.
  let organizationId: string;
  let projectId: string;
  let otherProjectId: string;
  let agentId: string;
  let summary: string;
  let comparison: string;
  let list: string;
  let usage: FakeUsage;

  beforeEach(async () => {
    organizationId = uuidv7();
    projectId = uuidv7();
    otherProjectId = uuidv7();
    agentId = uuidv7();
    summary = `/v1/organizations/${organizationId}/agent-outcomes/summary`;
    comparison = `/v1/organizations/${organizationId}/agents/${agentId}/version-comparison`;
    list = `/v1/organizations/${organizationId}/projects/${projectId}/agent-outcomes`;
    ({ app, usage } = await createApp());
    admin = await asMember(app, organizationId, ['admin']);
  });

  afterEach(async () => {
    await app.close();
  });

  /** Hephaestus's event, as its consumer would hand it to Kriterion's inbox. */
  async function fromHephaestus(
    eventType: string,
    payload: Record<string, unknown>,
    occurredAt = new Date(),
    project = projectId,
  ): Promise<void> {
    await app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt,
      organizationId,
      projectId: project,
      actor: null,
      payload,
    } as DomainEvent);
  }

  const created = (
    taskId: string,
    agentVersionId: string,
    at: Date,
    extra: Record<string, unknown> = {},
    project = projectId,
  ) =>
    fromHephaestus(
      'task.created',
      {
        taskId,
        parentTaskId: null,
        topLevelTaskId: taskId,
        agentId,
        agentVersionId,
        serviceAccountId: uuidv7(),
        requestedBy: 'user-1',
        idempotencyKey: `key-${taskId}`,
        status: 'queued',
        taskTemplateId: null,
        taskTemplateVersion: null,
        workContext: null,
        ...extra,
      },
      at,
      project,
    );

  const succeeded = (taskId: string, at: Date, project = projectId) =>
    fromHephaestus(
      'task.succeeded',
      {
        taskId,
        topLevelTaskId: taskId,
        agentId,
        requestedBy: 'user-1',
        primaryArtifactId: uuidv7(),
        artifactIds: [],
        approvedBy: null,
      },
      at,
      project,
    );

  const failed = (taskId: string, at: Date, failureReason = 'agent_failed') =>
    fromHephaestus(
      'task.failed',
      {
        taskId,
        topLevelTaskId: taskId,
        agentId,
        requestedBy: 'user-1',
        failureReason,
      },
      at,
    );

  const verified = (taskId: string, passed: boolean, round: number, at: Date) =>
    fromHephaestus(
      'task.verified',
      {
        taskId,
        executionId: uuidv7(),
        agentVersionId: uuidv7(),
        round,
        passed,
        results: [{ key: 'tests', outcome: passed ? 'passed' : 'failed' }],
      },
      at,
    );

  /** `count` finished tasks of a version: the first `successes` succeed. */
  async function finishedTasks(
    agentVersionId: string,
    count: number,
    successes: number,
    start: Date,
    extra: Record<string, unknown> = {},
  ): Promise<string[]> {
    const ids: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const taskId = uuidv7();
      const at = new Date(start.getTime() + index * 60_000);
      await created(taskId, agentVersionId, at, extra);
      if (index < successes)
        await succeeded(taskId, new Date(at.getTime() + 30_000));
      else await failed(taskId, new Date(at.getTime() + 30_000));
      ids.push(taskId);
    }
    return ids;
  }

  it('folds a task’s events in any order into one outcome', async () => {
    const taskId = uuidv7();
    const versionId = uuidv7();
    const t0 = new Date(Date.now() - 3_600_000);
    const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);

    // Its end before its start: kept, not counted yet.
    await succeeded(taskId, at(600));
    expect((await admin.get(list).expect(200)).body.items).toEqual([]);

    await created(taskId, versionId, at(0));
    // The second round first: the first round's result still wins.
    await verified(taskId, true, 2, at(300));
    await verified(taskId, false, 1, at(200));
    await fromHephaestus(
      'task.agent-reviewed',
      {
        taskId,
        executionId: uuidv7(),
        agentVersionId: versionId,
        reviewerAgentId: uuidv7(),
        reviewerAgentVersionId: uuidv7(),
        round: 1,
        outcome: 'changes_requested',
        sentBack: true,
        blocking: 2,
        notes: 1,
      },
      at(250),
    );
    const artifactId = uuidv7();
    const change = (from: string, to: string, seconds: number) =>
      fromHephaestus(
        'artifact.status-changed',
        { artifactId, taskId, from, to, revisionOf: null },
        at(seconds),
      );
    await change('pending', 'draft', 350);
    await change('draft', 'changes_requested', 400);
    await change('draft', 'final', 500);
    // Merged arrives before the pull request was opened: merged stays.
    const delivery = (state: string, seconds: number) =>
      fromHephaestus(
        'artifact.delivery-changed',
        { artifactId, taskId, kind: 'pull_request', state },
        at(seconds),
      );
    await delivery('merged', 900);
    await delivery('open', 550);
    // A rating withdrawn before it's heard of, another changed.
    const feedback = (type: string, payload: Record<string, unknown>) =>
      fromHephaestus(type, {
        feedbackId: uuidv7(),
        taskId,
        agentVersionId: versionId,
        ...payload,
      });
    await feedback('task.feedback-withdrawn', { rating: 'bad' });
    await feedback('task.feedback-recorded', {
      rating: 'bad',
      previousRating: null,
    });
    await feedback('task.feedback-recorded', {
      rating: 'good',
      previousRating: null,
    });
    await feedback('task.feedback-recorded', {
      rating: 'good',
      previousRating: 'bad',
    });
    await fromHephaestus(
      'task.outcome-recorded',
      {
        taskId,
        agentVersionId: versionId,
        status: 'succeeded',
        executions: 2,
        pausedSeconds: 60,
        reviewWaitSeconds: 120,
        skills: [{ name: 'triage', version: '1.2.0' }],
        knowledge: [
          { source: 'seshat', refId: uuidv7(), version: 3, use: 'read' },
        ],
      },
      at(600),
    );

    const [outcome] = (await admin.get(list).expect(200)).body.items;
    expect(outcome).toMatchObject({
      taskId,
      projectId,
      agentId,
      agentVersionId: versionId,
      origin: 'person',
      status: 'succeeded',
      createdAt: at(0).toISOString(),
      finishedAt: at(600).toISOString(),
      // 600 s less a minute paused and two waiting for review.
      durationSeconds: 420,
      executions: 2,
      verificationRounds: 2,
      firstRoundPassed: false,
      agentReviewRounds: 1,
      agentReviewBlockingFindings: 2,
      review: 'approved_after_changes',
      changesRequested: 1,
      delivery: 'merged',
      feedbackGood: 2,
      feedbackBad: 0,
      skills: [{ name: 'triage', version: '1.2.0' }],
      knowledgeUsed: 1,
    });

    // Retried and failed later: the latest end counts.
    await failed(taskId, at(1200), 'timeout');
    const [after] = (await admin.get(list).expect(200)).body.items;
    expect(after).toMatchObject({ status: 'failed', failureReason: 'timeout' });
    expect(after.version).toBeGreaterThan(outcome.version);
  });

  it('takes an announced outcome whole, leaving out the events it holds', async () => {
    const taskId = uuidv7();
    const versionId = uuidv7();
    const t0 = new Date(Date.now() - 3_600_000);
    const at = (seconds: number) => new Date(t0.getTime() + seconds * 1000);
    const announce = (seconds: number, extra: Record<string, unknown> = {}) =>
      fromHephaestus(
        'task.outcome-announced',
        {
          taskId,
          topLevelTaskId: taskId,
          parentTaskId: null,
          agentId,
          agentVersionId: versionId,
          taskTemplateId: null,
          taskTemplateVersion: null,
          requestedBy: 'kairos',
          createdAt: at(0).toISOString(),
          status: 'succeeded',
          failureReason: null,
          finishedAt: at(600).toISOString(),
          verification: { rounds: 2, firstRoundPassed: false, checked: true },
          agentReviews: { rounds: 1, blocking: 3 },
          decisions: { approvals: 1, rejections: 0, changesRequested: 1 },
          pullRequest: { state: 'open', changedAt: at(620).toISOString() },
          feedback: { good: 1, bad: 1 },
          executions: 2,
          pausedSeconds: 0,
          reviewWaitSeconds: 0,
          skills: [],
          knowledge: [],
          ...extra,
        },
        at(seconds),
      );

    // Its task.created never came: the announcement alone counts it.
    await announce(1000);
    const [outcome] = (await admin.get(list).expect(200)).body.items;
    expect(outcome).toMatchObject({
      taskId,
      agentVersionId: versionId,
      origin: 'automation',
      status: 'succeeded',
      createdAt: at(0).toISOString(),
      finishedAt: at(600).toISOString(),
      executions: 2,
      verificationRounds: 2,
      firstRoundPassed: false,
      agentReviewRounds: 1,
      agentReviewBlockingFindings: 3,
      review: 'approved_after_changes',
      delivery: 'pull_request_open',
      feedbackGood: 1,
      feedbackBad: 1,
    });

    // Events it holds, delivered late, count nothing more.
    await verified(taskId, true, 1, at(200));
    await fromHephaestus(
      'task.feedback-recorded',
      {
        feedbackId: uuidv7(),
        taskId,
        agentVersionId: versionId,
        rating: 'good',
        previousRating: 'bad',
      },
      at(900),
    );
    // Announcing again, or an older announcement, changes nothing.
    await announce(1000);
    await announce(800, { status: 'failed', failureReason: 'timeout' });
    const [same] = (await admin.get(list).expect(200)).body.items;
    expect(same).toMatchObject({
      verificationRounds: 2,
      firstRoundPassed: false,
      feedbackGood: 1,
      feedbackBad: 1,
      status: 'succeeded',
    });
    expect(same.version).toBe(outcome.version);

    // What happens after it counts: a rating changed, merged, a retry.
    await fromHephaestus(
      'task.feedback-recorded',
      {
        feedbackId: uuidv7(),
        taskId,
        agentVersionId: versionId,
        rating: 'good',
        previousRating: 'bad',
      },
      at(1100),
    );
    await fromHephaestus(
      'artifact.delivery-changed',
      { artifactId: uuidv7(), taskId, kind: 'pull_request', state: 'merged' },
      at(1150),
    );
    await verified(taskId, true, 1, at(1200));
    await failed(taskId, at(1300), 'timeout');
    const [later] = (await admin.get(list).expect(200)).body.items;
    expect(later).toMatchObject({
      feedbackGood: 2,
      feedbackBad: 0,
      delivery: 'merged',
      verificationRounds: 3,
      firstRoundPassed: false,
      status: 'failed',
      failureReason: 'timeout',
    });
  });

  it('counts evaluations apart, and subtasks and automations by origin', async () => {
    const versionId = uuidv7();
    const now = new Date(Date.now() - 3_600_000);
    await finishedTasks(versionId, 2, 2, now);
    await finishedTasks(versionId, 3, 0, now, { requestedBy: 'kriterion' });
    await finishedTasks(versionId, 1, 1, now, { requestedBy: 'kairos' });
    await finishedTasks(versionId, 1, 1, now, { parentTaskId: uuidv7() });

    const production = (await admin.get(summary).expect(200)).body;
    expect(production.groupBy).toBe('none');
    expect(production.groups[0].measures).toMatchObject({
      outcomes: 4,
      succeeded: 4,
      successRate: { hits: 4, count: 4, value: 1 },
    });
    const evaluation = (
      await admin.get(`${summary}?origin=evaluation`).expect(200)
    ).body;
    expect(evaluation.groups[0].measures).toMatchObject({
      outcomes: 3,
      failed: 3,
      failuresByReason: [{ reason: 'agent_failed', count: 3 }],
    });
    expect(
      (await admin.get(`${list}?origin=automation`).expect(200)).body.items,
    ).toHaveLength(1);
    expect((await admin.get(list).expect(200)).body.items).toHaveLength(4);
  });

  it('summarizes by version and week, and compares versions honestly', async () => {
    const older = uuidv7();
    const newer = uuidv7();
    const twoWeeksAgo = new Date(Date.now() - 14 * DAY);
    const lastWeek = new Date(Date.now() - 4 * DAY);
    await finishedTasks(older, 30, 12, twoWeeksAgo);
    await finishedTasks(newer, 30, 28, lastWeek);

    const byVersion = (
      await admin
        .get(`${summary}?groupBy=agent_version&agentId=${agentId}`)
        .expect(200)
    ).body.groups;
    expect(byVersion.map((group: { key: string }) => group.key).sort()).toEqual(
      [older, newer].sort(),
    );
    const newerGroup = byVersion.find(
      (group: { key: string }) => group.key === newer,
    );
    expect(newerGroup.measures.successRate).toMatchObject({
      hits: 28,
      count: 30,
    });
    expect(newerGroup.measures.successRate.low).toBeGreaterThan(0.7);

    const byWeek = (await admin.get(`${summary}?groupBy=week`).expect(200)).body
      .groups as { key: string }[];
    expect(byWeek.length).toBeGreaterThanOrEqual(2);
    expect(byWeek.map((group) => group.key)).toEqual(
      byWeek.map((group) => group.key).sort(),
    );
    expect(byWeek[0]!.key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${byWeek[0]!.key}T00:00:00Z`).getUTCDay()).toBe(1);

    // By default the version whose outcomes started last, against the one before.
    const compared = (await admin.get(comparison).expect(200)).body;
    expect(compared).toMatchObject({
      agentId,
      version: { agentVersionId: newer, evaluation: null },
      against: { agentVersionId: older },
      sameTemplates: false,
      taskTemplateIds: [],
    });
    const verdictOf = (measure: string) =>
      compared.verdicts.find(
        (entry: { measure: string }) => entry.measure === measure,
      )?.verdict;
    expect(verdictOf('successRate')).toBe('better');
    // Nobody reviewed or rated anything: too few to tell.
    expect(verdictOf('acceptedAsDelivered')).toBe('too_few');
    expect(verdictOf('ratedGood')).toBe('too_few');

    const reversed = (
      await admin
        .get(`${comparison}?versionId=${older}&againstVersionId=${newer}`)
        .expect(200)
    ).body;
    expect(reversed.verdicts[0]).toEqual({
      measure: 'successRate',
      verdict: 'worse',
    });
    await admin.get(`${comparison}?versionId=${uuidv7()}`).expect(404);
    await admin
      .get(
        `/v1/organizations/${organizationId}/agents/${uuidv7()}/version-comparison`,
      )
      .expect(404);
  });

  it('compares on the templates both versions ran when there are enough', async () => {
    const older = uuidv7();
    const newer = uuidv7();
    const shared = uuidv7();
    const start = new Date(Date.now() - 10 * DAY);
    await finishedTasks(older, 20, 10, start, {
      taskTemplateId: shared,
      taskTemplateVersion: 1,
    });
    await finishedTasks(older, 20, 20, start, {
      taskTemplateId: uuidv7(),
      taskTemplateVersion: 1,
    });
    await finishedTasks(newer, 20, 20, new Date(start.getTime() + DAY), {
      taskTemplateId: shared,
      taskTemplateVersion: 1,
    });

    const compared = (await admin.get(comparison).expect(200)).body;
    expect(compared).toMatchObject({
      sameTemplates: true,
      taskTemplateIds: [shared],
    });
    expect(compared.against.measures.successRate).toMatchObject({
      hits: 10,
      count: 20,
    });
    const all = (
      await admin.get(`${comparison}?sameTemplates=false`).expect(200)
    ).body;
    expect(all.sameTemplates).toBe(false);
    expect(all.against.measures.successRate).toMatchObject({
      hits: 30,
      count: 40,
    });
  });

  it('leaves infrastructure failures out of the comparison’s success rate', async () => {
    const versionId = uuidv7();
    const start = new Date(Date.now() - DAY);
    await finishedTasks(versionId, 2, 1, start);
    const taskId = uuidv7();
    await created(taskId, versionId, start);
    await failed(taskId, new Date(start.getTime() + 1000), 'infrastructure');

    const measures = (await admin.get(summary).expect(200)).body.groups[0]
      .measures;
    expect(measures).toMatchObject({
      infrastructureFailures: 1,
      successRate: { hits: 1, count: 3 },
    });
    const compared = (await admin.get(comparison).expect(200)).body;
    expect(compared.against).toBeNull();
    expect(compared.verdicts).toEqual([]);
    expect(compared.version.measures.successRate).toMatchObject({
      hits: 1,
      count: 2,
    });
  });

  it('detects a version doing clearly worse than the one before, once', async () => {
    const older = uuidv7();
    const newer = uuidv7();
    await finishedTasks(older, 30, 28, new Date(Date.now() - 10 * DAY));
    await finishedTasks(newer, 30, 10, new Date(Date.now() - 2 * DAY));
    const monitor = app.get(RegressionMonitor);
    const since = new Date(Date.now() - 11 * DAY);

    expect(await monitor.tick(new Date(), since)).toBe(1);
    // Again, or on another instance: nothing new.
    expect(await monitor.tick(new Date(), since)).toBe(0);
    expect(await monitor.check(organizationId, agentId)).toBe(0);

    const announced = (await outboxEvents(app)).filter(
      (event) =>
        event.eventType === 'agent-version.regression-detected' &&
        event.organizationId === organizationId,
    );
    expect(announced).toHaveLength(1);
    expect(announced[0]).toMatchObject({
      projectId: null,
      payload: {
        agentId,
        agentVersionId: newer,
        previousAgentVersionId: older,
        // No verification rounds: too few to tell on the first-round pass rate.
        measure: 'successRate',
        version: { hits: 10, count: 30 },
        previous: { hits: 28, count: 30 },
        sameTemplates: false,
      },
    });

    const compared = (await admin.get(comparison).expect(200)).body;
    expect(compared.regressions).toEqual([
      expect.objectContaining({
        measure: 'successRate',
        previousAgentVersionId: older,
        version: { hits: 10, count: 30 },
      }),
    ]);
    // Compared the other way round, the older version has none.
    const reversed = (
      await admin
        .get(`${comparison}?versionId=${older}&againstVersionId=${newer}`)
        .expect(200)
    ).body;
    expect(reversed.regressions).toEqual([]);
  });

  it("records each finished task's own cost, once it has settled, and sums it", async () => {
    const version = uuidv7();
    const [cheap, dear, failed, unpriced, idle] = await finishedTasks(
      version,
      5,
      2,
      new Date(Date.now() - 3_600_000),
    );
    usage.spend(cheap, '0.100000');
    usage.spend(dear, '0.400000');
    usage.spend(failed, '0.500000');
    usage.spend(unpriced, null);
    void idle; // no calls: it cost nothing
    const collector = app.get(OutcomeCostCollector);
    const costs = async () =>
      (await admin.get(`${list}?agentVersionId=${version}`).expect(200)).body
        .items as { taskId: string; costUsd: string | null }[];
    // Finished within the settling time: not read yet.
    await collector.tick(new Date(Date.now() - 3_600_000));
    expect((await costs()).every((outcome) => outcome.costUsd === null)).toBe(
      true,
    );
    expect(await collector.tick()).toBeGreaterThanOrEqual(5);
    expect(await collector.tick()).toBe(0);

    const outcomes = await costs();
    const costOf = (taskId: string) =>
      outcomes.find((outcome) => outcome.taskId === taskId)?.costUsd;
    expect(costOf(cheap)).toBe('0.100000');
    expect(costOf(unpriced)).toBeNull();
    expect(costOf(idle)).toBe('0.000000');

    const measures = (
      await admin.get(`${summary}?agentVersionId=${version}`).expect(200)
    ).body.groups[0].measures;
    expect(measures).toMatchObject({
      costedOutcomes: 4,
      costUsd: '1.000000',
      // Both successes were costed: $1 for two.
      costPerSucceededTaskUsd: '0.500000',
    });

    // A retry's later end: read again.
    usage.spend(failed, '0.900000');
    await succeeded(failed, new Date(Date.now() - 120_000));
    expect(await collector.tick()).toBe(1);
    const again = (
      await admin.get(`${summary}?agentVersionId=${version}`).expect(200)
    ).body.groups[0].measures;
    expect(again).toMatchObject({
      costUsd: '1.400000',
      costPerSucceededTaskUsd: '0.466667',
    });
  });

  it('tells nothing when the newer version is better, or there are too few', async () => {
    const older = uuidv7();
    const newer = uuidv7();
    await finishedTasks(older, 30, 10, new Date(Date.now() - 10 * DAY));
    await finishedTasks(newer, 10, 0, new Date(Date.now() - 2 * DAY));
    expect(
      await app.get(RegressionMonitor).check(organizationId, agentId),
    ).toBe(0);
    await finishedTasks(uuidv7(), 30, 29, new Date(Date.now() - DAY));
    expect(
      await app.get(RegressionMonitor).check(organizationId, agentId),
    ).toBe(0);
    // An agent without outcomes: nothing to compare.
    expect(
      await app.get(RegressionMonitor).check(organizationId, uuidv7()),
    ).toBe(0);
  });

  it('needs org:insights:read across the organization, or task:read in the project asked for', async () => {
    await finishedTasks(uuidv7(), 1, 1, new Date(Date.now() - DAY));
    const member = await asMember(app, organizationId, ['member'], {
      [projectId]: 'viewer',
    });
    await member.get(summary).expect(403);
    await member.get(comparison).expect(403);
    await member.get(`${summary}?projectId=${projectId}`).expect(200);
    await member.get(`${summary}?projectId=${otherProjectId}`).expect(404);
    await member.get(list).expect(200);
    await member
      .get(
        `/v1/organizations/${organizationId}/projects/${otherProjectId}/agent-outcomes`,
      )
      .expect(404);
    const outsider = await asMember(app, uuidv7(), ['admin']);
    await outsider.get(summary).expect(404);
    await admin.get(`${summary}?groupBy=month`).expect(400);
  });

  it('keeps one project’s outcomes out of another’s, and prunes them past retention', async () => {
    const versionId = uuidv7();
    const taskId = uuidv7();
    const start = new Date(Date.now() - DAY);
    await created(taskId, versionId, start, {}, otherProjectId);
    await succeeded(taskId, new Date(start.getTime() + 1000), otherProjectId);
    expect((await admin.get(list).expect(200)).body.items).toEqual([]);
    expect(
      (await admin.get(`${summary}?groupBy=project`).expect(200)).body.groups[0]
        .key,
    ).toBe(otherProjectId);

    const pruner = app.get(OutcomePruner);
    const rows = (): Promise<unknown[]> =>
      app
        .get(DataSource)
        .query('SELECT 1 FROM task_outcomes WHERE task_id = $1', [taskId]);
    await pruner.prune();
    expect(await rows()).toHaveLength(1);
    expect(
      await pruner.prune(new Date(Date.now() + 401 * DAY)),
    ).toBeGreaterThanOrEqual(1);
    expect(await rows()).toEqual([]);
  });
});
