import type { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { App } from 'supertest/types.js';
import { v7 as uuidv7 } from 'uuid';

import { EventInbox, type DomainEvent } from '@synaxis/core';
import { ConversationCollector } from '@synaxis/media';

import { asMember, createApp } from './app.js';
import type { FakeMediaFiles } from './fake-bots.js';
import type { FakeConversations } from './fake-conversations.js';
import type { FakePolis } from './fake-polis.js';
import { outboxEvents } from './outbox.js';

describe('Conversations with agents (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let conversations: FakeConversations;
  let files: FakeMediaFiles;
  let orgId: string;
  let projectId: string;
  let adaId: string;
  let graceId: string;
  const agentId = randomUUID();

  beforeEach(async () => {
    ({ app, polis, conversations, files } = await createApp());
    orgId = polis.organization();
    projectId = polis.project(orgId);
    adaId = polis.person(orgId, 'Ada Lovelace', 'user-editor');
    graceId = polis.person(orgId, 'Grace Hopper', 'user-grace');
  });

  afterEach(async () => {
    await app.close();
  });

  const editor = () =>
    asMember(app, orgId, ['member'], {
      sub: 'user-editor',
      projectRoles: { [projectId]: 'editor' },
    });
  const meetings = () => `/v1/organizations/${orgId}/meetings`;

  const createMeeting = async (body: Record<string, unknown> = {}) =>
    (
      await (
        await editor()
      )
        .post(meetings())
        .send({
          title: 'Release planning',
          purpose: 'Decide what goes into the release.',
          agenda: [{ key: 'scope', title: 'Scope', minutes: 15 }],
          projectId,
          participants: [
            { kind: 'person', personId: adaId },
            { kind: 'person', personId: graceId },
            { kind: 'agent', agentId, displayName: 'Planner' },
          ],
          channels: [{ medium: 'aether_text' }],
          ...body,
        })
        .expect(201)
    ).body as {
      id: string;
      participants: { id: string; kind: string; personId: string | null }[];
      channels: {
        id: string;
        medium: string;
        status: string;
        sessionId: string | null;
      }[];
    };

  const transition = async (id: string, action: string, status = 200) =>
    (await editor())
      .post(`${meetings()}/${id}/transitions`)
      .send({ action })
      .expect(status);

  it('opens the conversation when the meeting starts, keeps its people and writes its transcript when it ends', async () => {
    const meeting = await createMeeting();
    expect(meeting.channels).toEqual([
      expect.objectContaining({
        medium: 'aether_text',
        status: 'pending',
        sessionId: null,
      }),
    ]);

    const started = await transition(meeting.id, 'start');
    const channel = started.body.channels[0];
    expect(channel).toMatchObject({ status: 'live', councilVersionId: null });
    const session = conversations.sessions.get(channel.sessionId);
    expect(session?.request).toMatchObject({
      projectId,
      meetingId: meeting.id,
      agentId,
      startedBy: 'user-editor',
      people: [
        { userId: 'user-editor', name: 'Ada Lovelace' },
        { userId: 'user-grace', name: 'Grace Hopper' },
      ],
    });
    expect(session?.request.brief).toContain(
      'Purpose: Decide what goes into the release.',
    );
    expect(session?.request.brief).toContain('- Scope (15 minutes)');

    // Grace leaves the meeting: the session's people follow.
    const grace = meeting.participants.find((p) => p.personId === graceId);
    await (
      await editor()
    )
      .delete(`${meetings()}/${meeting.id}/participants/${grace?.id}`)
      .expect(200);
    expect(conversations.peopleSet.at(-1)).toEqual({
      sessionId: channel.sessionId,
      people: [{ userId: 'user-editor', name: 'Ada Lovelace' }],
    });
    // A conversation under way stays.
    await (
      await editor()
    )
      .delete(`${meetings()}/${meeting.id}/channels/${channel.id}`)
      .expect(409);

    const t0 = new Date(Date.now() + 1000);
    conversations.say(channel.sessionId, {
      author: { kind: 'user', agentId: null, userId: 'user-editor' },
      content: 'What should we ship?',
      createdAt: t0,
    });
    conversations.say(channel.sessionId, {
      role: 'assistant',
      author: { kind: 'agent', agentId, userId: null },
      content: '',
      createdAt: new Date(t0.getTime() + 500),
    });
    conversations.say(channel.sessionId, {
      role: 'tool',
      author: { kind: 'agent', agentId, userId: null },
      content: '{"found":3}',
      createdAt: new Date(t0.getTime() + 800),
    });
    conversations.say(channel.sessionId, {
      role: 'assistant',
      author: { kind: 'agent', agentId, userId: null },
      content: 'Search, and the export.',
      createdAt: new Date(t0.getTime() + 2000),
    });

    await transition(meeting.id, 'end');
    // Hephaestus not answering: tried again later.
    conversations.closeFailures = 1;
    await app.get(ConversationCollector).tick();
    expect(conversations.sessions.get(channel.sessionId)?.ended).toBe(false);
    await app.get(ConversationCollector).tick(new Date(Date.now() + 60_000));
    expect(conversations.sessions.get(channel.sessionId)?.ended).toBe(true);
    // Once only.
    await app.get(ConversationCollector).tick(new Date(Date.now() + 600_000));

    const viewer = await asMember(app, orgId, ['viewer'], {
      sub: 'user-viewer',
      projectRoles: { [projectId]: 'viewer' },
    });
    const transcripts = (
      await viewer.get(`${meetings()}/${meeting.id}/transcripts`).expect(200)
    ).body.items as {
      id: string;
      channelId: string;
      botId: string | null;
      provider: string;
      segmentCount: number;
      speakers: {
        speakerKey: string;
        label: string;
        participantId: string | null;
      }[];
    }[];
    const ada = meeting.participants.find((p) => p.personId === adaId);
    const planner = meeting.participants.find((p) => p.kind === 'agent');
    expect(transcripts).toEqual([
      expect.objectContaining({
        channelId: channel.id,
        botId: null,
        provider: 'aether',
        segmentCount: 2,
      }),
    ]);
    expect(transcripts[0].speakers).toEqual([
      expect.objectContaining({
        speakerKey: 'person:user-editor',
        label: 'Ada Lovelace',
        participantId: ada?.id,
      }),
      expect.objectContaining({
        speakerKey: `agent:${agentId}`,
        label: 'Planner',
        participantId: planner?.id,
      }),
    ]);
    const segments = (
      await viewer
        .get(
          `${meetings()}/${meeting.id}/transcripts/${transcripts[0].id}/segments`,
        )
        .expect(200)
    ).body.items as { speakerKey: string; text: string; startMs: number }[];
    expect(segments.map((s) => [s.speakerKey, s.text])).toEqual([
      ['person:user-editor', 'What should we ship?'],
      [`agent:${agentId}`, 'Search, and the export.'],
    ]);
    expect(segments[1].startMs - segments[0].startMs).toBe(2000);
    expect([...files.files.values()].map((f) => f.fileName)).toEqual([
      `transcript-${channel.id}.json`,
    ]);

    const finalized = (await outboxEvents(app)).filter(
      (e) => e.eventType === 'transcript.finalized',
    );
    expect(finalized.map((e) => e.payload)).toEqual([
      expect.objectContaining({
        meetingId: meeting.id,
        channelId: channel.id,
        medium: 'aether_text',
        councilTookPart: false,
        speakers: 2,
        speakersMapped: 2,
        segments: 2,
      }),
    ]);
  });

  it("talks to the meeting's council, its members' answers spoken for it", async () => {
    const councilId = randomUUID();
    const facilitator = randomUUID();
    const member = randomUUID();
    conversations.councilAgents = new Map([
      [facilitator, 'Chair'],
      [member, 'Critic'],
    ]);
    const meeting = await createMeeting({
      participants: [
        { kind: 'person', personId: adaId },
        { kind: 'agent', agentId, displayName: 'Planner' },
        { kind: 'council', councilId, displayName: 'Release council' },
      ],
    });
    const started = await transition(meeting.id, 'start');
    const channel = started.body.channels[0];
    expect(channel.councilVersionId).toEqual(expect.any(String));
    expect(
      conversations.sessions.get(channel.sessionId)?.request,
    ).toMatchObject({ councilId });
    const chair = {
      kind: 'facilitator' as const,
      agentId: facilitator,
      userId: null,
    };
    conversations.say(channel.sessionId, {
      role: 'assistant',
      author: chair,
      content: 'Let us hear the critic.',
      toolCalls: [
        {
          id: 'call-1',
          name: 'start_round',
          arguments: JSON.stringify({ question: 'Ship on Friday?' }),
        },
      ],
    });
    conversations.say(channel.sessionId, {
      role: 'assistant',
      author: { kind: 'member', agentId: member, userId: null },
      content: 'Too much scope.',
      roundId: randomUUID(),
    });
    conversations.say(channel.sessionId, {
      role: 'tool',
      author: chair,
      toolCallId: 'call-1',
      content: JSON.stringify({ round: 1, answers: [] }),
    });
    conversations.say(channel.sessionId, {
      role: 'assistant',
      author: chair,
      toolCalls: [
        {
          id: 'call-2',
          name: 'record_decision',
          arguments: JSON.stringify({
            title: 'Ship next week',
            decision: 'We cut scope and ship on the 5th.',
            rationale: 'The critic’s point.',
          }),
        },
        {
          id: 'call-3',
          name: 'write_synthesis',
          arguments: JSON.stringify({ content: 'Refused anyway.' }),
        },
      ],
    });
    conversations.say(channel.sessionId, {
      role: 'tool',
      author: chair,
      toolCallId: 'call-2',
      content: JSON.stringify({ decision: randomUUID(), status: 'proposed' }),
    });
    conversations.say(channel.sessionId, {
      role: 'tool',
      author: chair,
      toolCallId: 'call-3',
      content: JSON.stringify({ refused: 'No round to sum up.' }),
    });
    await transition(meeting.id, 'end');
    await app.get(ConversationCollector).tick();
    const transcript = (
      await (
        await editor()
      )
        .get(`${meetings()}/${meeting.id}/transcripts`)
        .expect(200)
    ).body.items[0] as {
      id: string;
      speakers: { label: string; participantId: string }[];
    };
    const council = meeting.participants.find((p) => p.kind === 'council');
    expect(transcript.speakers).toEqual([
      expect.objectContaining({
        label: 'Chair (Release council facilitator)',
        participantId: council?.id,
      }),
      expect.objectContaining({
        label: 'Critic (Release council member)',
        participantId: council?.id,
      }),
    ]);
    const segments = (
      await (
        await editor()
      )
        .get(
          `${meetings()}/${meeting.id}/transcripts/${transcript.id}/segments`,
        )
        .expect(200)
    ).body.items as { text: string }[];
    expect(segments.map((segment) => segment.text)).toEqual([
      'Let us hear the critic.',
      'Round 1 opened: Ship on Friday?',
      '(Round 1) Too much scope.',
      'Decision recorded: Ship next week\n\nWe cut scope and ship on the 5th.\n\nWhy: The critic’s point.',
    ]);
    const finalized = (await outboxEvents(app)).find(
      (e) => e.eventType === 'transcript.finalized',
    );
    expect(finalized?.payload).toMatchObject({ councilTookPart: true });
  });

  it('refuses a conversation it can’t hold', async () => {
    // Outside a project.
    await (
      await asMember(app, orgId, ['admin'], { sub: 'user-admin' })
    )
      .post(meetings())
      .send({ title: 'All hands', channels: [{ medium: 'aether_text' }] })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('MEETING_CHANNEL_INVALID'));
    // With a link, or twice.
    const meeting = await createMeeting();
    await (
      await editor()
    )
      .post(`${meetings()}/${meeting.id}/channels`)
      .send({ medium: 'aether_text' })
      .expect(409);
    await (
      await editor()
    )
      .post(`${meetings()}/${meeting.id}/channels`)
      .send({ medium: 'aether_text', url: 'https://example.com/x' })
      .expect(409);
    // A call still needs its link.
    await (
      await editor()
    )
      .post(`${meetings()}/${meeting.id}/channels`)
      .send({ medium: 'external_call' })
      .expect(409);

    // Two agents and no council: no one to talk to.
    const crowded = await createMeeting({
      participants: [
        { kind: 'agent', agentId, displayName: 'Planner' },
        { kind: 'agent', agentId: randomUUID(), displayName: 'Scribe' },
      ],
    });
    const refused = await transition(crowded.id, 'start', 409);
    expect(refused.body.code).toBe('MEETING_CONVERSATION_INVALID');

    // Hephaestus refusing, or not answering: the meeting doesn't start.
    conversations.next = 'refuse';
    const other = await createMeeting();
    expect((await transition(other.id, 'start', 409)).body.detail).toContain(
      'no published version',
    );
    conversations.next = 'down';
    await transition(other.id, 'start', 503);
    conversations.next = 'ok';
  });

  it('ends the channel when Hephaestus ends the session (idle)', async () => {
    const meeting = await createMeeting();
    const started = await transition(meeting.id, 'start');
    const sessionId = started.body.channels[0].sessionId as string;
    await app.get(EventInbox).receive('hephaestus', {
      eventId: uuidv7(),
      eventType: 'session.ended',
      schemaVersion: 1,
      aggregateId: sessionId,
      aggregateVersion: 2,
      occurredAt: new Date(),
      organizationId: orgId,
      projectId,
      actor: null,
      payload: {
        sessionId,
        agentId,
        agentVersionId: randomUUID(),
        startedBy: 'user-editor',
        reason: 'idle',
        meetingId: meeting.id,
      },
    } as DomainEvent);
    const after = await (
      await editor()
    )
      .get(`${meetings()}/${meeting.id}`)
      .expect(200);
    expect(after.body.status).toBe('live');
    expect(after.body.channels[0].status).toBe('ended');
    await app.get(ConversationCollector).tick();
    expect(conversations.sessions.get(sessionId)?.ended).toBe(true);
  });
});
