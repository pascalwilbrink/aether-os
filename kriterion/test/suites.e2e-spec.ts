import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@aether-os/krepis';

import { asMember, createApp } from './app.js';
import type { FakeTaskBriefs } from './fake-task-briefs.js';
import { outboxEvents } from './outbox.js';
import { MODEL, publishedEvaluator, suiteCase } from './suites.js';

describe('Suites (e2e)', () => {
  let app: INestApplication<App>;
  let briefs: FakeTaskBriefs;
  const organizationId = uuidv7();
  const base = `/v1/organizations/${organizationId}/suites`;

  beforeEach(async () => {
    ({ app, briefs } = await createApp());
  });

  afterEach(async () => {
    await app.close();
  });

  it('creates suites and immutable, numbered versions', async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const created = await admin
      .post(base)
      .send({ name: 'Bug fixes', description: 'Small failures' })
      .expect(201)
      .expect('location', new RegExp(`${base}/[0-9a-f-]{36}$`));
    expect(created.body).toMatchObject({
      name: 'Bug fixes',
      status: 'active',
      latestVersion: 0,
      createdBy: 'user-1',
    });
    const suiteId = created.body.id as string;

    const first = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({ cases: [suiteCase('a')] })
      .expect(201)
      .expect('location', `${base}/${suiteId}/versions/1`);
    expect(first.body).toMatchObject({ suiteId, version: 1 });
    const read = await admin.get(`${base}/${suiteId}`).expect(200);
    expect(read.headers.etag).toBe(`"${read.body.version}"`);
    const second = await admin
      .post(`${base}/${suiteId}/versions`)
      .set('If-Match', read.headers.etag)
      .send({ cases: [suiteCase('a'), suiteCase('b')] })
      .expect(201);
    // A version made from the suite as it was before: refused.
    const stale = await admin
      .post(`${base}/${suiteId}/versions`)
      .set('If-Match', read.headers.etag)
      .send({ cases: [suiteCase('c')] })
      .expect(412);
    expect(stale.body.code).toBe('VERSION_MISMATCH');
    expect(second.body.version).toBe(2);

    const viewer = await asMember(app, organizationId, ['viewer']);
    expect(
      (await viewer.get(`${base}/${suiteId}`).expect(200)).body,
    ).toMatchObject({ latestVersion: 2 });
    const versions = await viewer
      .get(`${base}/${suiteId}/versions`)
      .expect(200);
    expect(
      versions.body.items.map((v: { version: number }) => v.version),
    ).toEqual([2, 1]);
    const one = await viewer.get(`${base}/${suiteId}/versions/1`).expect(200);
    expect(one.body.cases).toHaveLength(1);
    await viewer.get(`${base}/${suiteId}/versions/3`).expect(404);
    await viewer.post(base).send({ name: 'Mine' }).expect(403);

    await admin
      .put(`${base}/${suiteId}`)
      .send({ name: 'Bugs', description: '' })
      .expect(200);
    await admin.post(`${base}/${suiteId}/archive`).expect(200);
    const refused = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({ cases: [suiteCase('a')] })
      .expect(409);
    expect(refused.body.code).toBe('SUITE_ARCHIVED');

    expect((await outboxEvents(app)).map((event) => event.eventType)).toEqual([
      'suite.created',
      'suite-version.created',
      'suite-version.created',
      'suite.updated',
      'suite.archived',
    ]);
    const versionEvent = (await outboxEvents(app))[1];
    expect(versionEvent).toMatchObject({
      aggregateId: suiteId,
      aggregateVersion: 2,
      projectId: null,
      payload: { suiteId, version: 1, cases: 1 },
    });
  });

  it("pins judge checks to their evaluator's version, and refuses what can't be evaluated", async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const suiteId = (await admin.post(base).send({ name: 'Bugs' }).expect(201))
      .body.id as string;
    const { evaluatorId, versionId } = await publishedEvaluator(
      admin,
      organizationId,
    );

    const pinned = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: [
          suiteCase('a', [{ type: 'judge', evaluatorId, threshold: 0.6 }]),
        ],
      })
      .expect(201);
    expect(pinned.body.cases[0].acceptanceCriteria[0].check).toEqual({
      type: 'judge',
      evaluatorId,
      evaluatorVersionId: versionId,
      threshold: 0.6,
    });

    const draft = (
      await admin
        .post(
          `/v1/organizations/${organizationId}/evaluators/${evaluatorId}/versions`,
        )
        .send({ rubric: 'Draft', model: MODEL })
        .expect(201)
    ).body.id as string;
    const refused = await admin
      .post(`${base}/${suiteId}/versions`)
      .send({
        cases: [
          suiteCase('a', [{ type: 'manual' }]),
          suiteCase('a', [
            { type: 'judge', evaluatorId: uuidv7() },
            { type: 'judge', evaluatorId, evaluatorVersionId: draft },
          ]),
        ],
      })
      .expect(409);
    expect(refused.body.code).toBe('SUITE_VERSION_INVALID');
    expect(refused.body.detail).toContain('manual check');
    expect(refused.body.detail).toContain('Case key a is used twice.');
    expect(refused.body.detail).toContain('has no evaluator');
    expect(refused.body.detail).toContain(
      `no published or deprecated version ${draft}`,
    );
    expect(
      (await admin.get(`${base}/${suiteId}`).expect(200)).body.latestVersion,
    ).toBe(1);
  });

  it("makes a version of tasks' briefs, saying which it skipped and why", async () => {
    const admin = await asMember(app, organizationId, ['admin']);
    const suiteId = (
      await admin.post(base).send({ name: 'From work' }).expect(201)
    ).body.id as string;
    const [used, again, running, files, manualOnly, excluded, other, replayed] =
      Array.from({ length: 8 }, () => uuidv7());
    const replayProject = uuidv7();
    const linkId = uuidv7();
    const fileId = uuidv7();
    briefs.finished(organizationId, replayed, {
      projectId: replayProject,
      replay: {
        repository: { linkId, baseCommit: 'd'.repeat(40) },
        inputFiles: [{ fileId }],
      },
    });
    briefs.finished(organizationId, used, {
      expectedOutcome: 'It works',
      requirements: [{ key: 'REQ-1', description: 'Emails ignore case' }],
      deliverables: [{ key: 'notes', kind: 'text', description: 'Notes' }],
      acceptanceCriteria: [
        {
          key: 'tests',
          description: 'Tests pass',
          requirementKey: 'REQ-1',
          check: { type: 'command', command: 'pnpm test' },
          source: 'task',
        },
        {
          key: 'looked',
          description: 'Someone looked',
          check: { type: 'manual' },
          source: 'task',
        },
        {
          key: 'deliverable.notes',
          description: 'Notes',
          check: { type: 'artifact', deliverable: 'notes' },
          source: 'deliverable',
        },
      ],
    });
    briefs.finished(organizationId, again);
    briefs.finished(organizationId, running, { status: 'running' });
    briefs.finished(organizationId, files, { needs: ['input_files'] });
    briefs.finished(organizationId, manualOnly, {
      acceptanceCriteria: [
        {
          key: 'looked',
          description: 'Someone looked',
          check: { type: 'manual' },
          source: 'task',
        },
      ],
    });
    briefs.finished(uuidv7(), other);

    const made = await admin
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({
        taskIds: [used, running, files, manualOnly, excluded, other, replayed],
        exclude: [excluded],
      })
      .expect(201);
    expect(made.body.used).toEqual([
      { taskId: used, caseKey: `task-${used}` },
      { taskId: replayed, caseKey: `task-${replayed}` },
    ]);
    expect(made.body.skipped).toEqual([
      { taskId: running, reason: 'unfinished' },
      { taskId: files, reason: 'input_files' },
      { taskId: manualOnly, reason: 'no_criteria' },
      { taskId: excluded, reason: 'excluded' },
      { taskId: other, reason: 'not_found' },
    ]);
    expect(made.body.version).toMatchObject({ version: 1 });
    expect(made.body.version.cases).toEqual([
      {
        key: `task-${used}`,
        title: `Task ${used}`,
        description: 'Fix the bug.',
        expectedOutcome: 'It works',
        requirements: [{ key: 'REQ-1', description: 'Emails ignore case' }],
        constraints: [],
        deliverables: [{ key: 'notes', kind: 'text', description: 'Notes' }],
        acceptanceCriteria: [
          {
            key: 'tests',
            description: 'Tests pass',
            requirementKey: 'REQ-1',
            check: { type: 'command', command: 'pnpm test' },
          },
        ],
        sourceTaskId: used,
      },
      expect.objectContaining({
        key: `task-${replayed}`,
        sourceTaskId: replayed,
        // Its repository at the commit it started from, and its files.
        projectId: replayProject,
        repository: { linkId, baseCommit: 'd'.repeat(40) },
        inputFiles: [{ fileId }],
      }),
    ]);

    // Kept cases, one task's case made again, an excluded task's dropped.
    const next = await admin
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({ taskIds: [again], keepCases: true })
      .expect(201);
    expect(
      next.body.version.cases.map((item: { key: string }) => item.key),
    ).toEqual([`task-${used}`, `task-${replayed}`, `task-${again}`]);
    const dropped = await admin
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({ taskIds: [again], keepCases: true, exclude: [used] })
      .expect(201);
    expect(
      dropped.body.version.cases.map((item: { key: string }) => item.key),
    ).toEqual([`task-${replayed}`, `task-${again}`]);

    const none = await admin
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({ taskIds: [running] })
      .expect(409);
    expect(none.body.code).toBe('SUITE_VERSION_INVALID');
    const viewer = await asMember(app, organizationId, ['viewer']);
    await viewer
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({ taskIds: [used] })
      .expect(403);
    briefs.unavailable = true;
    await admin
      .post(`${base}/${suiteId}/versions/from-tasks`)
      .send({ taskIds: [used] })
      .expect(503);
  });

  it("makes a suite from a platform service's command, once, and answers", async () => {
    const [used, running, evidence] = Array.from({ length: 3 }, () => uuidv7());
    briefs.finished(organizationId, used);
    briefs.finished(organizationId, running, { status: 'running' });
    briefs.finished(organizationId, evidence);
    const command = (
      payload: Record<string, unknown>,
      sub_type = 'service',
      eventId = uuidv7(),
    ) =>
      ({
        eventId,
        eventType: 'suite.create-from-tasks',
        schemaVersion: 1,
        aggregateId: eventId,
        aggregateVersion: 1,
        occurredAt: new Date(),
        organizationId,
        projectId: null,
        actor: { sub: 'agora', sub_type },
        payload,
      }) as DomainEvent;
    const deliver = (event: DomainEvent) =>
      app.get(EventInbox).receive('commands', event);
    const answers = async (eventType: string, idempotencyKey: string) =>
      (await outboxEvents(app)).filter(
        (event) =>
          event.eventType === eventType &&
          (event.payload as { idempotencyKey?: string }).idempotencyKey ===
            idempotencyKey,
      );

    const first = command({
      name: 'Opportunity',
      taskIds: [used, running, evidence],
      exclude: [evidence],
    });
    await deliver(first);
    await deliver(first);
    const created = await answers('suite.created-from-tasks', first.eventId);
    // Delivered again: answered again, with the same suite.
    expect(created).toHaveLength(2);
    expect(created[1].payload).toEqual(created[0].payload);
    expect(created[0].payload).toMatchObject({
      version: 1,
      used: 1,
      skipped: 2,
    });
    const { suiteId } = created[0].payload as { suiteId: string };
    const admin = await asMember(app, organizationId, ['admin']);
    const version = await admin
      .get(`${base}/${suiteId}/versions/1`)
      .expect(200);
    expect(version.body.cases.map((item: { key: string }) => item.key)).toEqual(
      [`task-${used}`],
    );

    // Nothing usable, a person's command, invalid fields: refused, no suite left.
    const none = command({ name: 'None', taskIds: [running] });
    await deliver(none);
    const fromPerson = command({ name: 'Person', taskIds: [used] }, 'user');
    await deliver(fromPerson);
    const invalid = command({ name: '', taskIds: ['x'] });
    await deliver(invalid);
    for (const [event, code] of [
      [none, 'SUITE_VERSION_INVALID'],
      [fromPerson, 'FORBIDDEN'],
      [invalid, 'VALIDATION_FAILED'],
    ] as const) {
      const [rejected] = await answers(
        'suite.create-from-tasks-rejected',
        event.eventId,
      );
      expect(rejected.payload).toMatchObject({ code });
    }
    const suites = await admin.get(base).expect(200);
    expect(
      suites.body.items.map((item: { name: string }) => item.name),
    ).toEqual(['Opportunity']);
  });
});
