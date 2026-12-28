import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';

import { ApprovalPolicies } from '@hephaestus/policies';
import {
  AgentRuntime,
  RUNNER_OPTIONS,
  SandboxProvisioner,
  TaskRunner,
  TaskTokens,
  type AgentRunInput,
} from '@hephaestus/runner';

import { PublishedSkill, publishedAgent } from './agora.js';
import { createApp, MISSING_ID } from './app.js';
import { asMember, type Client } from './auth.js';
import type { FakePolis } from './fake-polis.js';
import { FakeApprovalPolicies } from './fake-policies.js';
import {
  FakeAgentRuntime,
  FakeSandboxProvisioner,
  FakeTaskTokens,
  testRunnerOptions,
} from './fake-runner.js';

const SERVICE_ACCOUNT = '0193a1b2-c3d4-7e5f-8a9b-0000000000aa';
const versionBody = (capabilities: string[]) => ({
  instructions: 'Be helpful.',
  model: { provider: 'anthropic', model: 'claude' },
  capabilities,
  tools: [],
  skills: [],
  runtime: {
    provider: 'local',
    executionMode: 'standard' as const,
    sandboxRequired: false,
  },
});
const SKILL_MD =
  '---\nname: triage\ndescription: Sort issues.\n---\nSort them.';

/** A skill curator's evidence and tools (docs/skill-evolution.md, step 4). */
describe('Skill curation (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let runtime: FakeAgentRuntime;
  let orgId: string;
  let projectId: string;
  let owner: Client;
  let base: string;

  beforeEach(async () => {
    runtime = new FakeAgentRuntime();
    ({ app, polis } = await createApp((builder) =>
      builder
        .overrideProvider(ApprovalPolicies)
        .useValue(new FakeApprovalPolicies())
        .overrideProvider(RUNNER_OPTIONS)
        .useValue(testRunnerOptions())
        .overrideProvider(AgentRuntime)
        .useValue(runtime)
        .overrideProvider(TaskTokens)
        .useValue(new FakeTaskTokens())
        .overrideProvider(SandboxProvisioner)
        .useValue(new FakeSandboxProvisioner()),
    ));
    orgId = polis.organization();
    projectId = polis.project(orgId);
    owner = await asMember(app, orgId, ['owner']);
    base = `/v1/organizations/${orgId}/projects/${projectId}/tasks`;
  });

  afterEach(async () => {
    await app.close();
  });

  async function run(): Promise<void> {
    const runner = app.get(TaskRunner);
    await runner.tick();
    await runner.drain();
  }

  function task(
    key: string,
    agentId: string,
    extra: Record<string, unknown> = {},
  ) {
    return owner
      .post(base)
      .set('idempotency-key', key)
      .send({
        title: 'Triage the inbox',
        description: 'Sort the new issues.',
        agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        ...extra,
      });
  }

  it('takes finished tasks the person can read as evidence, and refuses others', async () => {
    const { agentId } = await publishedAgent(app, orgId, versionBody([]));
    const done = (await task('done', agentId).expect(201)).body.id as string;
    const waiting = (await task('waiting', agentId).expect(201)).body
      .id as string;
    // Only the first finished.
    await app
      .get(DataSource)
      .query(`UPDATE tasks SET status = 'succeeded' WHERE id = $1`, [done]);

    await task('unknown', agentId, { evidence: { taskIds: [MISSING_ID] } })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('TASK_EVIDENCE_INVALID'));
    await task('unfinished', agentId, { evidence: { taskIds: [waiting] } })
      .expect(409)
      .expect(({ body }) => {
        expect(body.code).toBe('TASK_EVIDENCE_INVALID');
        expect(body.detail).toContain(waiting);
      });

    // Another project's task, which a project member can't read.
    const other = polis.project(orgId);
    const outside = (
      await owner
        .post(`/v1/organizations/${orgId}/projects/${other}/tasks`)
        .set('idempotency-key', 'outside')
        .send({
          title: 'Elsewhere',
          description: 'Elsewhere.',
          agentId,
          serviceAccountId: SERVICE_ACCOUNT,
        })
        .expect(201)
    ).body.id as string;
    await app
      .get(DataSource)
      .query(`UPDATE tasks SET status = 'cancelled' WHERE id = $1`, [outside]);
    const member = await asMember(app, orgId, ['member'], {
      [projectId]: 'editor',
    });
    await member
      .post(base)
      .set('idempotency-key', 'not-readable')
      .send({
        title: 'Curate',
        description: 'Curate.',
        agentId,
        serviceAccountId: SERVICE_ACCOUNT,
        evidence: { taskIds: [outside] },
      })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('TASK_EVIDENCE_INVALID'));

    const curating = await task('curating', agentId, {
      evidence: { taskIds: [done, done] },
    }).expect(201);
    expect(curating.body.evidence).toEqual({ taskIds: [done] });
    const [created] = (await app
      .get(DataSource)
      .query(
        `SELECT message FROM outbox WHERE routing_key = 'task.created' AND message->>'aggregateId' = $1`,
        [curating.body.id],
      )) as { message: { payload: { evidenceTaskIds: string[] } } }[];
    expect(created.message.payload.evidenceTaskIds).toEqual([done]);
  });

  it("gives a curator its evidence, the organization's skills and a way to propose one", async () => {
    const { agentId } = await publishedAgent(app, orgId, versionBody([]));
    const { agentId: curatorId } = await publishedAgent(
      app,
      orgId,
      versionBody(['skill_curation']),
    );
    await PublishedSkill.create(app, orgId, [
      { path: 'SKILL.md', content: SKILL_MD },
    ]);
    const done = (await task('done', agentId).expect(201)).body.id as string;
    runtime.behaviour = (input) =>
      Promise.resolve({
        outcome: 'completed',
        summary: `Sorted ${input.task.id}.`,
      });
    await run();
    expect(runtime.runs[0].curation).toBeNull();

    let seen: Record<string, unknown> = {};
    runtime.behaviour = async (input: AgentRunInput) => {
      const curation = input.curation!;
      seen = {
        ids: curation.evidenceTaskIds,
        evidence: await curation.evidence(done),
        other: await curation.evidence(input.task.id),
        skill: await curation.skill('triage', null),
        missing: await curation.skill('triage', 7),
      };
      await expect(
        curation.propose({
          skillName: 'triage',
          agentId,
          candidateId: null,
          rationale: 'Sorting kept failing.',
          files: [{ path: 'notes.md', content: 'x' }],
        }),
      ).rejects.toThrow('SKILL.md');
      seen.proposal = await curation.propose({
        skillName: 'triage',
        agentId,
        candidateId: null,
        rationale: 'Sorting kept failing.',
        files: [{ path: 'SKILL.md', content: SKILL_MD + '\nCheck labels.' }],
      });
      return { outcome: 'completed', summary: 'Proposed.' };
    };
    const curating = (
      await task('curating', curatorId, {
        evidence: { taskIds: [done] },
      }).expect(201)
    ).body.id as string;
    await run();

    expect(seen.ids).toEqual([done]);
    expect(seen.other).toBeNull();
    expect(seen.missing).toBeNull();
    expect(seen.skill).toMatchObject({ name: 'triage', version: 1 });
    expect(seen.evidence).toMatchObject({
      taskId: done,
      status: 'succeeded',
      brief: { description: 'Sort the new issues.' },
      artifacts: [
        expect.objectContaining({
          kind: 'text',
          primary: true,
          content: `Sorted ${done}.`,
        }),
      ],
      ratings: [],
    });
    expect(
      (seen.evidence as { activity: unknown[] }).activity.length,
    ).toBeGreaterThan(0);

    const [submitted] = (await app
      .get(DataSource)
      .query(
        `SELECT message FROM outbox WHERE routing_key = 'skill-candidate.submitted'`,
      )) as {
      message: { aggregateId: string; payload: Record<string, unknown> };
    }[];
    const { submissionId } = seen.proposal as { submissionId: string };
    expect(submitted.message.aggregateId).toBe(submissionId);
    expect(submitted.message.payload).toMatchObject({
      submissionId,
      taskId: curating,
      agentId,
      skillName: 'triage',
      candidateId: null,
      submittedBy: SERVICE_ACCOUNT,
      files: [{ path: 'SKILL.md', content: SKILL_MD + '\nCheck labels.' }],
    });
    const status = await owner.get(`${base}/${curating}`).expect(200);
    expect(status.body.status).toBe('succeeded');
    expect(status.body.primaryArtifactId).toBe(submissionId);
  });
});
