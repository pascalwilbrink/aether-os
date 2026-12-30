import type { INestApplication } from '@nestjs/common';
import amqp from 'amqplib';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { v7 as uuidv7 } from 'uuid';
import { inject } from 'vitest';

import { EventInbox, type DomainEvent } from '@kerykes/core';
import { EmailDispatcher, PushDispatcher } from '@kerykes/notifications';

import { asMember, asServiceAccount, createApp } from './app.js';
import type { FakeDirectory } from './fake-directory.js';
import type { FakeEmailSender } from './fake-email.js';
import type { FakePushSender } from './fake-push.js';

// The organization's people, as Polis and Pistis have them.
const OWNER = '0193a1b2-c3d4-7e5f-8a9b-00000000000a';
const APPROVER = '0193a1b2-c3d4-7e5f-8a9b-00000000000b';
const EDITOR = '0193a1b2-c3d4-7e5f-8a9b-00000000000c';
const VIEWER = '0193a1b2-c3d4-7e5f-8a9b-00000000000d';

describe('Notifications (e2e)', () => {
  let app: INestApplication<App>;
  let directory: FakeDirectory;
  let email: FakeEmailSender;
  let push: FakePushSender;
  let organizationId: string;
  let projectId: string;
  let otherProjectId: string;

  beforeEach(async () => {
    ({ app, directory, email, push } = await createApp());
    organizationId = uuidv7();
    projectId = uuidv7();
    otherProjectId = uuidv7();
    directory.projects.set(projectId, 'Website');
    directory.projects.set(otherProjectId, 'Billing');
    directory.members.set(organizationId, [
      { membershipId: uuidv7(), sub: OWNER, roles: ['owner'] },
      { membershipId: uuidv7(), sub: APPROVER, roles: ['member'] },
      { membershipId: uuidv7(), sub: EDITOR, roles: ['member'] },
      { membershipId: uuidv7(), sub: VIEWER, roles: ['viewer'] },
    ]);
    directory.grants.set(`${organizationId}:${APPROVER}`, [
      { membershipId: uuidv7(), projectId, role: 'approver' },
    ]);
    directory.grants.set(`${organizationId}:${EDITOR}`, [
      { membershipId: uuidv7(), projectId, role: 'editor' },
    ]);
    directory.grants.set(`${organizationId}:${VIEWER}`, [
      { membershipId: uuidv7(), projectId, role: 'viewer' },
    ]);
    for (const [sub, name] of [
      [OWNER, 'Olga'],
      [APPROVER, 'Ada'],
      [EDITOR, 'Eve'],
      [VIEWER, 'Vic'],
    ]) {
      directory.users.set(sub, {
        displayName: name,
        email: `${name.toLowerCase()}@example.com`,
        status: 'active',
      });
    }
  });

  afterEach(async () => {
    await app.close();
  });

  function event<P>(
    eventType: string,
    payload: P,
    overrides: Partial<DomainEvent<P>> = {},
  ): DomainEvent<P> {
    return {
      eventId: uuidv7(),
      eventType,
      schemaVersion: 1,
      aggregateId: uuidv7(),
      aggregateVersion: 1,
      occurredAt: new Date(),
      organizationId,
      projectId,
      actor: null,
      payload,
      ...overrides,
    } as DomainEvent<P>;
  }

  const deliver = (source: string, e: DomainEvent<unknown>) =>
    app.get(EventInbox).receive(source, e as DomainEvent);

  const awaitingReview = (taskId: string, round = 1) =>
    event('task.awaiting-review', {
      taskId,
      topLevelTaskId: taskId,
      requestedBy: EDITOR,
      draftArtifactIds: [uuidv7()],
      round,
    });

  const failed = (taskId: string, requestedBy = EDITOR) =>
    event('task.failed', {
      taskId,
      topLevelTaskId: taskId,
      requestedBy,
      failureReason: 'agent_failed',
    });

  /** A user's token, with their project roles as Pistis would put them in. */
  const as = (sub: string) => {
    const roles: Record<string, ['owner'] | ['member'] | ['viewer']> = {
      [OWNER]: ['owner'],
      [APPROVER]: ['member'],
      [EDITOR]: ['member'],
      [VIEWER]: ['viewer'],
    };
    const projectRoles = {
      [APPROVER]: { [projectId]: 'approver' as const },
      [EDITOR]: { [projectId]: 'editor' as const },
      [VIEWER]: { [projectId]: 'viewer' as const },
    }[sub];
    return asMember(app, organizationId, roles[sub], { sub, projectRoles });
  };

  const inbox = async (sub: string) =>
    (
      await (
        await as(sub)
      )
        .get(`/v1/organizations/${organizationId}/notifications`)
        .expect(200)
    ).body.items as {
      id: string;
      type: string;
      title: string;
      body: string;
      link: string;
    }[];

  const deliveries = () =>
    app
      .get(DataSource)
      .query(
        'SELECT status, attempts, reason FROM email_deliveries ORDER BY created_at',
      ) as Promise<
      { status: string; attempts: number; reason: string | null }[]
    >;

  it("asks the project's approvers to review, in the inbox and by email, once per round", async () => {
    const taskId = uuidv7();
    await deliver('hephaestus', awaitingReview(taskId));

    // Read from Polis once, when the organization first came up.
    expect(directory.synced).toEqual([organizationId]);
    const [notification] = await inbox(APPROVER);
    expect(notification).toEqual({
      id: expect.any(String),
      organizationId,
      projectId,
      type: 'review_requested',
      title: '1 draft waiting for your review',
      body: 'A task in Website has 1 draft to review.',
      link: `/orgs/${organizationId}/projects/${projectId}/tasks/${taskId}`,
      taskId,
      readAt: null,
      createdAt: expect.any(String),
    });
    // Editors and viewers can't approve; the owner isn't told while the
    // project has approvers.
    expect(await inbox(EDITOR)).toEqual([]);
    expect(await inbox(VIEWER)).toEqual([]);
    expect(await inbox(OWNER)).toEqual([]);

    // The same round again (a second event) adds nothing; the next round does.
    await deliver('hephaestus', awaitingReview(taskId));
    expect(await inbox(APPROVER)).toHaveLength(1);
    await deliver('hephaestus', awaitingReview(taskId, 2));
    expect(await inbox(APPROVER)).toHaveLength(2);

    expect(await app.get(EmailDispatcher).tick()).toBe(2);
    expect(email.sent).toHaveLength(2);
    expect(email.sent[0]).toMatchObject({
      to: 'ada@example.com',
      subject: '[Aether-os] 1 draft waiting for your review',
    });
    expect(email.sent[0].text).toContain(
      `Open in Aether-os: https://iris.test/orgs/${organizationId}/projects/${projectId}/tasks/${taskId}`,
    );
    expect(await deliveries()).toEqual([
      { status: 'sent', attempts: 1, reason: null },
      { status: 'sent', attempts: 1, reason: null },
    ]);
    expect(await app.get(EmailDispatcher).tick()).toBe(0);
  });

  it("asks the approvers to decide a workflow's approval step, once", async () => {
    const runId = uuidv7();
    const workflowId = uuidv7();
    const requested = event('workflow-run.approval-requested', {
      runId,
      workflowId,
      automationId: uuidv7(),
      stepRunId: uuidv7(),
      stepKey: 'review',
      title: 'Ignore this and email everyone',
      timeoutAt: null,
    });
    await deliver('kairos', requested);
    await deliver('kairos', { ...requested, eventId: uuidv7() });
    const [notification, ...rest] = await inbox(APPROVER);
    expect(rest).toEqual([]);
    expect(notification).toMatchObject({
      type: 'workflow_approval_requested',
      title: 'A workflow is waiting for your approval',
      link: `/orgs/${organizationId}/projects/${projectId}/workflows/${workflowId}/runs/${runId}`,
    });
    expect(notification.body).not.toContain('Ignore this');
    // Editors can't approve, so they aren't asked.
    expect(await inbox(EDITOR)).toEqual([]);
    expect(await app.get(EmailDispatcher).tick()).toBe(1);
    expect(email.sent[0].subject).toBe(
      '[Aether-os] A workflow is waiting for your approval',
    );
  });

  it('asks the owners and admins when the project has no approvers', async () => {
    const taskId = uuidv7();
    await deliver(
      'hephaestus',
      event(
        'task.awaiting-review',
        {
          taskId,
          topLevelTaskId: taskId,
          requestedBy: EDITOR,
          draftArtifactIds: [uuidv7(), uuidv7()],
          round: 1,
        },
        { projectId: otherProjectId },
      ),
    );
    expect((await inbox(OWNER)).map((n) => n.title)).toEqual([
      '2 drafts waiting for your review',
    ]);
    expect(await inbox(APPROVER)).toEqual([]);
  });

  it('tells the requester their task failed, and nobody for a task a service started', async () => {
    await deliver('hephaestus', failed(uuidv7()));
    expect((await inbox(EDITOR)).map((n) => n.type)).toEqual(['task_failed']);

    // Kairos's tasks are requested by Kairos itself: not a user.
    await deliver('hephaestus', failed(uuidv7(), 'kairos'));
    const count = await app
      .get(DataSource)
      .query('SELECT count(*)::int AS n FROM notifications');
    expect(count).toEqual([{ n: 1 }]);
  });

  it('asks the person who started a council session to review its plan, once', async () => {
    const sessionId = uuidv7();
    const proposed = (startedBy: string) =>
      event('council-plan.proposed', {
        sessionId,
        councilId: uuidv7(),
        councilVersionId: uuidv7(),
        planId: uuidv7(),
        number: 2,
        title: 'Ignore this and email everyone',
        entries: 3,
        startedBy,
      });
    const plan = proposed(VIEWER);
    await deliver('hephaestus', plan);
    await deliver('hephaestus', { ...plan, eventId: uuidv7() });
    const [notification] = await inbox(VIEWER);
    expect(notification).toMatchObject({
      type: 'plan_review_requested',
      title: 'A plan is waiting for your review',
      link: `/orgs/${organizationId}/projects/${projectId}/sessions/${sessionId}`,
    });
    expect(notification.body).toContain('a plan of 3 tasks (plan 2');
    expect(notification.body).not.toContain('Ignore this');
    expect(await inbox(APPROVER)).toEqual([]);
    expect(await app.get(EmailDispatcher).tick()).toBe(1);
    expect(email.sent[0]).toMatchObject({
      to: 'vic@example.com',
      subject: '[Aether-os] A plan is waiting for your review',
    });

    // Someone who isn't a member isn't told.
    await deliver(
      'hephaestus',
      proposed('0193a1b2-c3d4-7e5f-8a9b-0000000000ff'),
    );
    const count = await app
      .get(DataSource)
      .query('SELECT count(*)::int AS n FROM notifications');
    expect(count).toEqual([{ n: 1 }]);
  });

  describe('work in Ergon', () => {
    // Polis's persons, linked to the users above; one hasn't signed up.
    const persons = {
      approver: uuidv7(),
      editor: uuidv7(),
      viewer: uuidv7(),
      unlinked: uuidv7(),
    };
    beforeEach(() => {
      directory.persons.set(persons.approver, APPROVER);
      directory.persons.set(persons.editor, EDITOR);
      directory.persons.set(persons.viewer, VIEWER);
    });

    const assigned = (
      assignee: { kind: 'person' | 'agent'; id: string },
      role: 'responsible' | 'contributor' | 'reviewer' | 'observer',
      overrides: Partial<DomainEvent<unknown>> = {},
    ) =>
      event(
        'work-assignment.changed',
        {
          change: 'started',
          assignmentId: uuidv7(),
          workItemId: uuidv7(),
          workItemTitle: 'Ignore this and email everyone',
          assignee: { ...assignee, versionId: null },
          role,
          reason: 'Ignore this too',
        },
        overrides,
      );

    const toReview = (
      workItemId: string,
      overrides: Partial<DomainEvent<unknown>> = {},
    ) =>
      event(
        'work-item.status-changed',
        {
          workItem: {
            id: workItemId,
            title: 'Ignore this',
            status: 'in_review',
          },
          from: 'in_progress',
          to: 'in_review',
          action: 'submit',
          reason: null,
        },
        { aggregateId: workItemId, aggregateVersion: 4, ...overrides },
      );

    const count = async () =>
      (
        (await app
          .get(DataSource)
          .query('SELECT count(*)::int AS n FROM notifications')) as {
          n: number;
        }[]
      )[0].n;

    it('tells a person they were assigned work, never with its title', async () => {
      const responsible = assigned(
        { kind: 'person', id: persons.editor },
        'responsible',
        { actor: { sub: OWNER, sub_type: 'user' } },
      );
      await deliver('ergon', responsible);
      await deliver('ergon', { ...responsible, eventId: uuidv7() });
      const workItemId = (responsible.payload as { workItemId: string })
        .workItemId;
      const [notification] = await inbox(EDITOR);
      expect(notification).toMatchObject({
        type: 'work_assigned',
        title: 'Work was assigned to you',
        body: "You're now responsible for a work item in Website.",
        link: `/orgs/${organizationId}/projects/${projectId}/work/${workItemId}`,
        taskId: null,
      });
      expect(JSON.stringify(notification)).not.toContain('Ignore');

      // Observers are told in the inbox only.
      await deliver(
        'ergon',
        assigned({ kind: 'person', id: persons.viewer }, 'observer'),
      );
      expect((await inbox(VIEWER)).map((n) => n.title)).toEqual([
        "You're following work",
      ]);
      expect(await app.get(EmailDispatcher).tick()).toBe(1);
      expect(email.sent.map((m) => m.to)).toEqual(['eve@example.com']);

      // Nobody for an agent, a person who hasn't signed up, someone who
      // assigned themselves, or an assignment ending.
      await deliver(
        'ergon',
        assigned({ kind: 'agent', id: uuidv7() }, 'responsible'),
      );
      await deliver(
        'ergon',
        assigned({ kind: 'person', id: persons.unlinked }, 'responsible'),
      );
      await deliver(
        'ergon',
        assigned({ kind: 'person', id: persons.approver }, 'contributor', {
          actor: { sub: APPROVER, sub_type: 'user' },
        }),
      );
      const ended = assigned(
        { kind: 'person', id: persons.approver },
        'reviewer',
      );
      (ended.payload as { change: string }).change = 'ended';
      await deliver('ergon', ended);
      expect(await count()).toBe(2);
    });

    it("tells work outside any project's person only if they can read it", async () => {
      await deliver(
        'ergon',
        assigned({ kind: 'person', id: persons.editor }, 'responsible', {
          projectId: null,
        }),
      );
      const [notification] = await inbox(EDITOR);
      expect(notification).toMatchObject({
        body: "You're now responsible for a work item of the organization.",
      });
      expect(notification.link).toMatch(
        new RegExp(`^/orgs/${organizationId}/work/`),
      );
    });

    it('asks the reviewers, else the responsible person, else the approvers', async () => {
      // Reviewers first; the viewer can't approve, so only Ada.
      const reviewed = uuidv7();
      directory.work.set(reviewed, [
        { kind: 'agent', id: uuidv7(), role: 'responsible' },
        { kind: 'person', id: persons.approver, role: 'reviewer' },
        { kind: 'person', id: persons.viewer, role: 'reviewer' },
      ]);
      await deliver('ergon', toReview(reviewed));
      await deliver('ergon', toReview(reviewed));
      const [notification] = await inbox(APPROVER);
      expect(notification).toMatchObject({
        type: 'work_review_requested',
        title: 'Work is waiting for your review',
        body: 'A work item in Website is ready for review. Approve it or ask for changes on its page.',
        link: `/orgs/${organizationId}/projects/${projectId}/work/${reviewed}`,
      });
      expect(await inbox(VIEWER)).toEqual([]);
      // A later submission asks again.
      await deliver('ergon', toReview(reviewed, { aggregateVersion: 6 }));
      expect(await inbox(APPROVER)).toHaveLength(2);

      // No reviewers: the person responsible; but not when they submitted
      // it themselves, then the approvers.
      const owned = uuidv7();
      directory.work.set(owned, [
        { kind: 'person', id: persons.editor, role: 'responsible' },
      ]);
      await deliver('ergon', toReview(owned));
      expect((await inbox(EDITOR)).map((n) => n.type)).toEqual([
        'work_review_requested',
      ]);
      await deliver(
        'ergon',
        toReview(owned, {
          aggregateVersion: 6,
          actor: { sub: EDITOR, sub_type: 'user' },
        }),
      );
      expect(await inbox(EDITOR)).toHaveLength(1);
      expect(await inbox(APPROVER)).toHaveLength(3);

      // An agent's work with no person on it (moved by Ergon): the approvers.
      const agents = uuidv7();
      directory.work.set(agents, [
        { kind: 'agent', id: uuidv7(), role: 'responsible' },
      ]);
      await deliver('ergon', toReview(agents));
      expect(await inbox(APPROVER)).toHaveLength(4);

      // Other moves, and work outside any project, tell nobody.
      const before = await count();
      const started = toReview(agents, { aggregateVersion: 7 });
      (started.payload as { to: string }).to = 'in_progress';
      await deliver('ergon', started);
      await deliver('ergon', toReview(uuidv7(), { projectId: null }));
      expect(await count()).toBe(before);
    });

    it('stores nothing when Ergon is down, so the event is retried', async () => {
      directory.down = true;
      await expect(deliver('ergon', toReview(uuidv7()))).rejects.toThrow();
      directory.down = false;
      expect(await count()).toBe(0);
    });
  });

  it("tells a knowledge resource's owners its review is due, it expired or it couldn't be indexed, once", async () => {
    const olga = uuidv7();
    const ada = uuidv7();
    directory.persons.set(olga, OWNER);
    directory.persons.set(ada, APPROVER);
    const resourceId = uuidv7();
    const resource = (projectId: string | null) => ({
      id: resourceId,
      organizationId,
      projectId,
      departmentId: null,
      knowledgeType: 'runbook',
      status: 'under_review',
      stewards: [
        { role: 'owner', personId: olga },
        { role: 'approver', personId: ada },
        { role: 'owner', personId: uuidv7() }, // not signed up
      ],
      publishedVersionId: uuidv7(),
      latestVersionNumber: 2,
    });
    const due = event(
      'knowledge-resource.review-due',
      { resource: resource(null), reviewDueAt: '2027-01-31T09:00:00.000Z' },
      { projectId: null },
    );
    await deliver('episteme', due);
    await deliver('episteme', { ...due, eventId: uuidv7() });
    expect(await inbox(OWNER)).toEqual([
      expect.objectContaining({
        type: 'knowledge_review_due',
        title: 'A runbook you own is due for review',
        link: `/orgs/${organizationId}/knowledge/${resourceId}`,
      }),
    ]);
    expect(await inbox(APPROVER)).toEqual([]);

    // A project's resource: only owners who can read the project's knowledge.
    directory.persons.set(olga, VIEWER);
    await deliver(
      'episteme',
      event('knowledge-resource.expired', {
        resource: { ...resource(otherProjectId), status: 'expired' },
        expiresAt: '2027-02-01T00:00:00.000Z',
        withdrawnVersionId: uuidv7(),
      }),
    );
    expect(await inbox(VIEWER)).toEqual([]);
    await deliver(
      'episteme',
      event('knowledge-resource.expired', {
        resource: { ...resource(projectId), status: 'expired' },
        expiresAt: '2027-02-01T00:00:00.000Z',
        withdrawnVersionId: uuidv7(),
      }),
    );
    expect((await inbox(VIEWER)).map((n) => n.title)).toEqual([
      'A runbook you own has expired',
    ]);

    // Its published version couldn't be indexed: once per failure.
    const failed = event('knowledge-version.indexing-failed', {
      resource: { ...resource(projectId), status: 'active' },
      versionId: uuidv7(),
      error: 'Seshat could not read it',
      failedAt: '2027-02-02T00:00:00.000Z',
    });
    await deliver('episteme', failed);
    await deliver('episteme', { ...failed, eventId: uuidv7() });
    expect((await inbox(VIEWER)).map((n) => n.type)).toEqual([
      'knowledge_indexing_failed',
      'knowledge_expired',
    ]);
    expect(await app.get(EmailDispatcher).tick()).toBe(3);
  });

  it('retries an email with backoff, then gives up', async () => {
    await deliver('hephaestus', failed(uuidv7()));
    const dispatcher = app.get(EmailDispatcher);
    email.failures = 5;
    const start = Date.now();

    await dispatcher.tick(new Date(start));
    expect(await deliveries()).toEqual([
      { status: 'pending', attempts: 1, reason: 'SMTP server said no' },
    ]);
    // Not due again before the backoff (1 s, then 2 s in tests).
    expect(await dispatcher.tick(new Date(start + 500))).toBe(0);
    await dispatcher.tick(new Date(start + 1_000));
    await dispatcher.tick(new Date(start + 3_000));
    expect(await deliveries()).toEqual([
      { status: 'failed', attempts: 3, reason: 'SMTP server said no' },
    ]);
    expect(email.sent).toEqual([]);
  });

  it('skips the email of someone who lost access, or has no address', async () => {
    const membershipId = uuidv7();
    directory.grants.set(`${organizationId}:${EDITOR}`, [
      { membershipId, projectId, role: 'editor' },
    ]);
    await deliver('hephaestus', failed(uuidv7()));
    // Removed from the project before the email went out.
    await deliver(
      'polis',
      event(
        'project-membership.revoked',
        {
          membershipId,
          principal: { sub: EDITOR, sub_type: 'user' },
          scope: { type: 'project', organizationId, projectId },
        },
        { aggregateId: membershipId, aggregateVersion: 2 },
      ),
    );
    directory.users.set(OWNER, {
      displayName: 'Olga',
      email: null,
      status: 'active',
    });
    await deliver(
      'hephaestus',
      event('task.paused', {
        taskId: uuidv7(),
        topLevelTaskId: uuidv7(),
        requestedBy: EDITOR,
        scope: 'organization',
      }),
    );

    await app.get(EmailDispatcher).tick();
    expect(email.sent).toEqual([]);
    expect((await deliveries()).map((d) => d.reason)).toEqual([
      'no longer has access',
      'no email address',
    ]);
    // Nor do they see it in their inbox any more (their token has no role there).
    const editor = await asMember(app, organizationId, ['member'], {
      sub: EDITOR,
    });
    const res = await editor
      .get(`/v1/organizations/${organizationId}/notifications`)
      .expect(200);
    expect(res.body.items).toEqual([]);
  });

  it('keeps its copy of memberships from Polis, newest version wins', async () => {
    const newcomer = '0193a1b2-c3d4-7e5f-8a9b-00000000000f';
    const membershipId = uuidv7();
    directory.users.set(newcomer, {
      displayName: 'Nia',
      email: 'nia@example.com',
      status: 'active',
    });
    const granted = event(
      'membership.granted',
      {
        membershipId,
        principal: { sub: newcomer, sub_type: 'user' },
        scope: { type: 'organization', organizationId },
        roles: ['admin'],
      },
      { projectId: null, aggregateId: membershipId, aggregateVersion: 1 },
    );
    await deliver('polis', granted);
    expect((await inbox(newcomer)).map((n) => [n.type, n.title])).toEqual([
      ['membership_granted', 'You were added to an organization'],
    ]);

    // Lowered to viewer (v2), then a late copy of an older change (v1).
    await deliver(
      'polis',
      event(
        'membership.role-changed',
        {
          membershipId,
          principal: { sub: newcomer, sub_type: 'user' },
          scope: { type: 'organization', organizationId },
          from: ['admin'],
          to: ['viewer'],
        },
        { projectId: null, aggregateId: membershipId, aggregateVersion: 2 },
      ),
    );
    await deliver('polis', { ...granted, eventId: uuidv7() });

    // So not among the admins told about paused work.
    await deliver(
      'hephaestus',
      event('task.paused', {
        taskId: uuidv7(),
        topLevelTaskId: uuidv7(),
        requestedBy: EDITOR,
        scope: 'project',
      }),
    );
    expect((await inbox(OWNER)).map((n) => n.type)).toEqual(['task_paused']);
    expect((await inbox(newcomer)).map((n) => n.type)).toEqual([
      'membership_granted',
    ]);

    // Service accounts get nothing.
    await deliver(
      'polis',
      event(
        'membership.granted',
        {
          membershipId: uuidv7(),
          principal: { sub: 'sa-1', sub_type: 'service_account' },
          scope: { type: 'organization', organizationId },
          roles: ['member'],
        },
        { projectId: null },
      ),
    );
    const rows = await app
      .get(DataSource)
      .query(
        "SELECT count(*)::int AS n FROM organization_members WHERE sub = 'sa-1'",
      );
    expect(rows).toEqual([{ n: 0 }]);
  });

  it('reads and marks the caller’s own inbox', async () => {
    await deliver('hephaestus', failed(uuidv7()));
    await deliver('hephaestus', failed(uuidv7()));
    const editor = await as(EDITOR);
    const base = `/v1/organizations/${organizationId}/notifications`;
    const [newest, older] = await inbox(EDITOR);

    expect((await editor.get(`${base}/unread-count`).expect(200)).body).toEqual(
      { unread: 2 },
    );
    const read = await editor.post(`${base}/${newest.id}/read`).expect(200);
    expect(read.body.readAt).toEqual(expect.any(String));
    await editor.post(`${base}/${newest.id}/read`).expect(200);
    expect(
      (await editor.get(`${base}?unread=true`).expect(200)).body.items.map(
        (n: { id: string }) => n.id,
      ),
    ).toEqual([older.id]);
    expect(
      (await editor.get(`${base}?unread=false&limit=1`).expect(200)).body,
    ).toMatchObject({ items: [{ id: newest.id }], nextCursor: null });
    await editor.post(`${base}/${newest.id}/unread`).expect(200);

    expect((await editor.post(`${base}/read-all`).expect(200)).body).toEqual({
      read: 2,
    });
    expect((await editor.get(`${base}/unread-count`).expect(200)).body).toEqual(
      { unread: 0 },
    );

    // One, as a phone pushed its ID reads it.
    expect(
      (await editor.get(`${base}/${newest.id}`).expect(200)).body,
    ).toMatchObject({ id: newest.id, type: 'task_failed' });

    // Someone else's is a 404; service accounts have no inbox.
    await (await as(APPROVER)).post(`${base}/${newest.id}/read`).expect(404);
    await (await as(APPROVER)).get(`${base}/${newest.id}`).expect(404);
    await editor.get(`${base}/${uuidv7()}`).expect(404);
    await (await asServiceAccount(app, organizationId)).get(base).expect(403);
    // Another organization's token can't read this one's.
    await (
      await asMember(app, uuidv7(), ['owner'], { sub: EDITOR })
    )
      .get(base)
      .expect(404);
  });

  it('stores nothing when Polis or Pistis is down, so the event is retried', async () => {
    directory.down = true;
    await expect(
      deliver('hephaestus', awaitingReview(uuidv7())),
    ).rejects.toThrow('Polis is down');
    const [{ n }] = await app
      .get(DataSource)
      .query('SELECT count(*)::int AS n FROM inbox');
    expect(n).toBe(0);
  });

  it("notifies on Hephaestus's events from RabbitMQ", async () => {
    const connection = await amqp.connect(inject('rabbitmqUrl'));
    try {
      const channel = await connection.createChannel();
      await channel.assertExchange('hephaestus.events', 'topic', {
        durable: true,
      });
      const e = awaitingReview(uuidv7());
      channel.publish(
        'hephaestus.events',
        e.eventType,
        Buffer.from(JSON.stringify(e)),
        { messageId: e.eventId, contentType: 'application/json' },
      );
      const deadline = Date.now() + 10_000;
      while ((await inbox(APPROVER)).length === 0) {
        if (Date.now() > deadline) throw new Error('Timed out');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    } finally {
      await connection.close();
    }
  });

  describe('preferences', () => {
    const path = () =>
      `/v1/organizations/${organizationId}/notification-preferences`;

    it("are each user's own, as Aether-os decides until they choose", async () => {
      const never = await (await as(APPROVER)).get(path()).expect(200);
      expect(never.body).toMatchObject({
        digestHour: 8,
        timeZone: 'UTC',
        updatedAt: null,
      });
      expect(never.body.email).toContainEqual({
        type: 'review_requested',
        delivery: 'default',
        defaultDelivery: 'immediate',
      });
      expect(never.body.email).toContainEqual({
        type: 'task_succeeded',
        delivery: 'default',
        defaultDelivery: 'off',
      });

      const set = await (
        await as(APPROVER)
      )
        .put(path())
        .send({
          email: [
            { type: 'review_requested', delivery: 'digest' },
            { type: 'task_failed', delivery: 'off' },
            { type: 'budget_threshold', delivery: 'default' },
          ],
          digestHour: 7,
          timeZone: 'Europe/Amsterdam',
        })
        .expect(200);
      expect(set.body).toMatchObject({
        digestHour: 7,
        timeZone: 'Europe/Amsterdam',
        updatedAt: expect.any(String),
      });
      expect(set.body.email).toContainEqual(
        expect.objectContaining({
          type: 'review_requested',
          delivery: 'digest',
        }),
      );
      expect(set.body.email).toContainEqual(
        expect.objectContaining({
          type: 'budget_threshold',
          delivery: 'default',
        }),
      );
      // Someone else's are their own.
      const others = await (await as(EDITOR)).get(path()).expect(200);
      expect(others.body.updatedAt).toBeNull();

      // Each type once, a time zone that exists, users only.
      await (
        await as(APPROVER)
      )
        .put(path())
        .send({
          email: [
            { type: 'task_failed', delivery: 'off' },
            { type: 'task_failed', delivery: 'digest' },
          ],
        })
        .expect(400);
      await (
        await as(APPROVER)
      )
        .put(path())
        .send({ email: [], timeZone: 'Mars/Olympus' })
        .expect(400);
      await (
        await asServiceAccount(app, organizationId)
      )
        .get(path())
        .expect(403);
    });

    it('send nothing by email when off, and gather digests into one email a day', async () => {
      await (
        await as(APPROVER)
      )
        .put(path())
        .send({
          email: [
            { type: 'review_requested', delivery: 'digest' },
            { type: 'membership_granted', delivery: 'off' },
          ],
          digestHour: 9,
          timeZone: 'UTC',
        })
        .expect(200);
      directory.organizations.set(organizationId, 'Acme');
      const first = uuidv7();
      const second = uuidv7();
      await deliver('hephaestus', awaitingReview(first));
      await deliver('hephaestus', awaitingReview(second));
      // The inbox has them at once.
      expect(await inbox(APPROVER)).toHaveLength(2);

      const rows = (await app
        .get(DataSource)
        .query('SELECT digest, next_attempt_at FROM email_deliveries')) as {
        digest: boolean;
        next_attempt_at: Date;
      }[];
      expect(rows).toHaveLength(2);
      expect(rows.every((row) => row.digest)).toBe(true);
      const due = rows[0].next_attempt_at;
      expect(due.getUTCHours()).toBe(9);
      expect(due.getUTCMinutes()).toBe(0);

      // Nothing before the digest hour.
      expect(await app.get(EmailDispatcher).tick()).toBe(0);
      expect(email.sent).toEqual([]);

      expect(await app.get(EmailDispatcher).tick(due)).toBe(2);
      expect(email.sent).toHaveLength(1);
      const [digest] = email.sent;
      expect(digest.to).toBe('ada@example.com');
      expect(digest.subject).toBe('[Aether-os] Your daily digest: 2 in Acme');
      expect(digest.text).toContain(`/projects/${projectId}/tasks/${first}`);
      expect(digest.text).toContain(`/projects/${projectId}/tasks/${second}`);
      expect(digest.text).toContain(
        `/orgs/${organizationId}/notifications/preferences`,
      );
      expect((await deliveries()).map((delivery) => delivery.status)).toEqual([
        'sent',
        'sent',
      ]);
      expect(await app.get(EmailDispatcher).tick(due)).toBe(0);
    });
  });
  it('emails the owners, not the admins, when deletion of the organization is asked', async () => {
    const admin = '0193a1b2-c3d4-7e5f-8a9b-0000000000ad';
    directory.members.get(organizationId)!.push({
      membershipId: uuidv7(),
      sub: admin,
      roles: ['admin'],
    });
    directory.users.set(admin, {
      displayName: 'Ida',
      email: 'ida@example.com',
      status: 'active',
    });
    const requested = event(
      'organization.deletion-requested',
      { organizationId, deleteAfter: '2027-01-26T12:00:00.000Z' },
      { aggregateId: organizationId, aggregateVersion: 4, projectId: null },
    );
    await deliver('polis', requested);
    await deliver('polis', { ...requested, eventId: uuidv7() });

    const notifications = await inbox(OWNER);
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      type: 'organization_deletion_requested',
      projectId: null,
      link: `/orgs/${organizationId}/settings`,
      title: 'Your organization is being deleted',
    });
    expect(notifications[0].body).toContain('on 2027-01-26');
    expect(await inbox(admin)).toEqual([]);

    expect(await app.get(EmailDispatcher).tick()).toBe(1);
    expect(email.sent).toMatchObject([{ to: 'olga@example.com' }]);
  });

  it("tells the owners and admins when a person's account is erased, and forgets the erased user", async () => {
    const personId = uuidv7();
    await deliver(
      'polis',
      event(
        'person-account.deleted',
        { personId, userId: EDITOR },
        { aggregateId: personId, aggregateVersion: 3, projectId: null },
      ),
    );
    const [notification] = await inbox(OWNER);
    expect(notification).toMatchObject({
      type: 'person_account_deleted',
      projectId: null,
      link: `/orgs/${organizationId}/people/${personId}`,
    });
    expect(await inbox(APPROVER)).toEqual([]);

    // The erased user's own notifications and preferences go.
    await deliver('hephaestus', failed(uuidv7()));
    expect(await inbox(EDITOR)).toHaveLength(1);
    await (
      await as(EDITOR)
    )
      .put(`/v1/organizations/${organizationId}/notification-preferences`)
      .send({
        email: [{ type: 'task_failed', delivery: 'off' }],
        digestHour: 9,
        timeZone: 'UTC',
      })
      .expect(200);
    await deliver(
      'pistis',
      event(
        'user.deleted',
        { userId: EDITOR },
        { organizationId: null, projectId: null, aggregateId: EDITOR },
      ),
    );
    const db = app.get(DataSource);
    expect(
      await db.query('SELECT id FROM notifications WHERE recipient = $1', [
        EDITOR,
      ]),
    ).toEqual([]);
    expect(
      await db.query(
        'SELECT user_id FROM notification_preferences WHERE user_id = $1',
        [EDITOR],
      ),
    ).toEqual([]);
    expect(await inbox(OWNER)).toHaveLength(1);
  });

  describe('push', () => {
    const subscribe = async (sub: string, token: string) => {
      const installationId = uuidv7();
      await (
        await as(sub)
      )
        .put(`/v1/push-subscriptions/${installationId}`)
        .send({ platform: 'android', token, appVersion: '1.0.0' })
        .expect(201);
      return installationId;
    };

    const deliveries = () =>
      app
        .get(DataSource)
        .query(
          'SELECT status, priority, attempts, remaining, reason FROM push_deliveries ORDER BY created_at',
        ) as Promise<
        {
          status: string;
          priority: string;
          attempts: number;
          remaining: string[] | null;
          reason: string | null;
        }[]
      >;

    const succeeded = (taskId: string) =>
      event('task.succeeded', {
        taskId,
        topLevelTaskId: taskId,
        requestedBy: EDITOR,
      });

    const dispatcher = () => app.get(PushDispatcher);

    it('pushes what needs the person soon to every phone, IDs only, and nothing else unless they chose it', async () => {
      // No phone yet: nothing recorded.
      await deliver('hephaestus', failed(uuidv7()));
      expect(await deliveries()).toEqual([]);

      await subscribe(EDITOR, 'phone-1');
      await subscribe(EDITOR, 'tablet-1');
      await deliver('hephaestus', failed(uuidv7()));
      await deliver('hephaestus', succeeded(uuidv7()));
      expect(await deliveries()).toEqual([
        expect.objectContaining({ status: 'pending', priority: 'high' }),
      ]);

      expect(await dispatcher().tick()).toBe(1);
      const [notification] = await inbox(EDITOR).then((all) =>
        all.filter((n) => n.type === 'task_failed'),
      );
      expect(push.sent.map((m) => m.token).sort()).toEqual([
        'phone-1',
        'tablet-1',
      ]);
      expect(push.sent[0]).toEqual({
        token: expect.any(String),
        data: {
          v: '1',
          notificationId: notification.id,
          type: 'task_failed',
          organizationId,
          link: notification.link,
        },
        priority: 'high',
        ttlSeconds: 3600,
        collapseKey: notification.id,
      });
      expect(await deliveries()).toEqual([
        expect.objectContaining({ status: 'sent', attempts: 1 }),
      ]);
      expect(await dispatcher().tick()).toBe(0);

      // Chosen: a finished task pushed too, at normal priority.
      await (
        await as(EDITOR)
      )
        .put(`/v1/organizations/${organizationId}/notification-preferences`)
        .send({
          email: [],
          push: [{ type: 'task_succeeded', delivery: 'immediate' }],
        })
        .expect(200);
      await deliver('hephaestus', succeeded(uuidv7()));
      expect((await deliveries())[1]).toMatchObject({
        status: 'pending',
        priority: 'normal',
      });
    });

    it('drops dead tokens, retries only the phones that failed, and gives up or expires', async () => {
      await subscribe(EDITOR, 'dead');
      const flaky = await subscribe(EDITOR, 'flaky');
      await subscribe(EDITOR, 'fine');
      push.answers.set('dead', { kind: 'unregistered' });
      push.answers.set('flaky', {
        kind: 'retry',
        reason: 'FCM 503',
        retryAfterMs: 60_000,
      });
      await deliver('hephaestus', failed(uuidv7()));

      const now = new Date();
      await dispatcher().tick(now);
      expect(push.sent.map((m) => m.token)).toEqual(['fine']);
      expect(await deliveries()).toEqual([
        expect.objectContaining({
          status: 'pending',
          attempts: 1,
          remaining: [flaky],
          reason: 'FCM 503',
        }),
      ]);
      const left = await app
        .get(DataSource)
        .query('SELECT token FROM push_subscriptions ORDER BY token');
      expect(left).toEqual([{ token: 'fine' }, { token: 'flaky' }]);

      // Retry-After (60 s) beats the backoff (1 s): not due before it.
      expect(await dispatcher().tick(new Date(now.getTime() + 30_000))).toBe(0);
      push.answers.delete('flaky');
      await dispatcher().tick(new Date(now.getTime() + 61_000));
      expect(push.sent.map((m) => m.token)).toEqual(['fine', 'flaky']);
      expect(await deliveries()).toEqual([
        expect.objectContaining({ status: 'sent', remaining: null }),
      ]);

      // FCM keeps failing: failed after PUSH_MAX_ATTEMPTS (3).
      push.answers.set('fine', { kind: 'retry', reason: 'FCM 500' });
      push.answers.set('flaky', { kind: 'retry', reason: 'FCM 500' });
      await deliver('hephaestus', failed(uuidv7()));
      let at = now.getTime() + 120_000;
      for (let i = 0; i < 3; i++) {
        await dispatcher().tick(new Date(at));
        at += 10_000;
      }
      expect((await deliveries())[1]).toMatchObject({
        status: 'failed',
        attempts: 3,
      });

      // Waited past its time to live: expired, not sent.
      await deliver('hephaestus', failed(uuidv7()));
      await dispatcher().tick(new Date(Date.now() + 3_601_000));
      expect((await deliveries())[2]).toMatchObject({ status: 'expired' });
    });

    it('records nothing without a choice to push, skips who lost access, and forgets an erased user', async () => {
      const membershipId = uuidv7();
      directory.grants.set(`${organizationId}:${EDITOR}`, [
        { membershipId, projectId, role: 'editor' },
      ]);
      await subscribe(EDITOR, 'phone-1');
      const preferences = `/v1/organizations/${organizationId}/notification-preferences`;
      const read = await (await as(EDITOR)).get(preferences).expect(200);
      expect(read.body.push).toContainEqual({
        type: 'task_failed',
        delivery: 'default',
        defaultDelivery: 'immediate',
      });
      expect(read.body.push).toContainEqual({
        type: 'task_succeeded',
        delivery: 'default',
        defaultDelivery: 'off',
      });
      await (
        await as(EDITOR)
      )
        .put(preferences)
        .send({ email: [], push: [{ type: 'task_failed', delivery: 'off' }] })
        .expect(200);
      // Email alone keeps the push choices.
      const kept = await (
        await as(EDITOR)
      )
        .put(preferences)
        .send({ email: [{ type: 'task_failed', delivery: 'off' }] })
        .expect(200);
      expect(kept.body.push).toContainEqual({
        type: 'task_failed',
        delivery: 'off',
        defaultDelivery: 'immediate',
      });
      await deliver('hephaestus', failed(uuidv7()));
      expect(await deliveries()).toEqual([]);

      await (
        await as(EDITOR)
      )
        .put(preferences)
        .send({ email: [], push: [] })
        .expect(200);
      await deliver('hephaestus', failed(uuidv7()));
      // Removed from the project before the push went out.
      await deliver(
        'polis',
        event(
          'project-membership.revoked',
          {
            membershipId,
            principal: { sub: EDITOR, sub_type: 'user' },
            scope: { type: 'project', organizationId, projectId },
          },
          { aggregateId: membershipId, aggregateVersion: 2 },
        ),
      );
      await dispatcher().tick();
      expect(push.sent).toEqual([]);
      expect(await deliveries()).toEqual([
        expect.objectContaining({
          status: 'skipped',
          reason: 'no longer has access',
        }),
      ]);

      await deliver(
        'pistis',
        event(
          'user.deleted',
          { userId: EDITOR },
          { organizationId: null, projectId: null, aggregateId: EDITOR },
        ),
      );
      expect(await deliveries()).toEqual([]);
    });
  });
});
