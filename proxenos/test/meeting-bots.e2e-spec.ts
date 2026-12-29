import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';

import { svixSignature } from '@proxenos/meeting-bots';

import {
  asMember,
  asPlatform,
  createApp,
  type FakeSecretStore,
} from './app.js';
import type { FakePolis } from './fake-polis.js';
import { FakeRecall, recall } from './fake-recall.js';
import { outboxEvents } from './outbox.js';

const SECRET = `whsec_${Buffer.from('recall-webhook-secret').toString('base64')}`;
const MEETING = '0193a1b2-c3d4-7e5f-8a9b-000000000001';
const BOT = '0193a1b2-c3d4-7e5f-8a9b-000000000002';

describe('Recall.ai: connection, bots, webhooks (e2e)', () => {
  let app: INestApplication<App>;
  let polis: FakePolis;
  let secrets: FakeSecretStore;
  let orgId: string;
  let delivery = 0;

  beforeEach(async () => {
    ({ app, polis, secrets } = await createApp());
    orgId = polis.organization();
  });

  afterEach(async () => {
    await app.close();
  });

  const synaxis = () =>
    asPlatform(app, ['platform:read', 'platform:manage'], 'synaxis');

  async function connect(status: number, apiKey = FakeRecall.GOOD_KEY) {
    const owner = await asMember(app, orgId, ['owner']);
    return owner
      .put(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .send({ region: 'eu-central-1', apiKey, webhookSecret: SECRET })
      .expect(status);
  }

  async function sendBot(
    status: number,
    botId = BOT,
    meetingUrl = 'https://meet.google.com/abc-defg-hij',
  ) {
    return (await synaxis())
      .post(`/v1/organizations/${orgId}/meeting-bots`)
      .send({
        botId,
        meetingId: MEETING,
        meetingUrl,
        botName: 'Aether-os notes',
        capabilities: ['transcribe', 'record_audio'],
      })
      .expect(status);
  }

  /** A bot sent with a live transcript: Recall streams it to the URL given. */
  async function connectedLive() {
    const live = 'https://synaxis.example/v1/recall/realtime/b/?token=t0k3n';
    const res = await (
      await synaxis()
    )
      .post(`/v1/organizations/${orgId}/meeting-bots`)
      .send({
        botId: '0193a1b2-c3d4-7e5f-8a9b-000000000009',
        meetingId: MEETING,
        meetingUrl: 'https://meet.google.com/abc-defg-xyz',
        botName: 'Aether-os notes',
        capabilities: ['transcribe'],
        realtimeTranscriptUrl: live,
      })
      .expect(201);
    expect(
      recall.bots.get(res.body.providerBotId)!.body.recording_config,
    ).toMatchObject({
      transcript: {
        provider: {
          recallai_streaming: {
            mode: 'prioritize_low_latency',
            language_code: 'en',
          },
        },
      },
      realtime_endpoints: [
        { type: 'webhook', url: live, events: ['transcript.data'] },
      ],
    });
  }

  /** Recall's webhook for a bot, signed with the organization's secret. */
  function webhook(
    event: string,
    providerBotId: string,
    options: { id?: string; secret?: string; organizationId?: string } = {},
  ) {
    const body = Buffer.from(
      JSON.stringify({
        event,
        data: {
          data: {
            code: event.slice('bot.'.length),
            sub_code: event === 'bot.fatal' ? 'meeting_not_found' : null,
            updated_at: new Date().toISOString(),
          },
          bot: { id: providerBotId, metadata: {} },
        },
      }),
    );
    const id = options.id ?? `msg_${++delivery}`;
    const timestamp = String(Math.floor(Date.now() / 1000));
    return request(app.getHttpServer())
      .post(`/v1/webhooks/recall/${options.organizationId ?? orgId}`)
      .set('content-type', 'application/json')
      .set('webhook-id', id)
      .set('webhook-timestamp', timestamp)
      .set(
        'webhook-signature',
        svixSignature(options.secret ?? SECRET, id, timestamp, body),
      )
      .send(body.toString());
  }

  it('connects an account: the key checked with Recall, kept in OpenBao, never shown', async () => {
    const member = await asMember(app, orgId, ['member']);
    const before = await member
      .get(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .expect(200);
    expect(before.body).toMatchObject({
      connected: false,
      version: 0,
      webhookUrl: `https://proxenos.test/v1/webhooks/recall/${orgId}`,
    });

    const refused = await connect(409, 'recall-key-wrong-0000');
    expect(refused.body.code).toBe('RECALL_KEY_REFUSED');

    await member
      .put(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .send({
        region: 'eu-central-1',
        apiKey: FakeRecall.GOOD_KEY,
        webhookSecret: SECRET,
      })
      .expect(403);

    const res = await connect(200);
    expect(res.body).toMatchObject({
      connected: true,
      region: 'eu-central-1',
      keyHint: '1234',
      version: 1,
      connectedBy: 'user-1',
    });
    expect(res.headers.etag).toBe('"1"');
    expect(JSON.stringify(res.body)).not.toContain(FakeRecall.GOOD_KEY);
    expect(secrets.written.get(`orgs/${orgId}/proxenos/recall`)).toEqual({
      apiKey: FakeRecall.GOOD_KEY,
      webhookSecret: SECRET,
    });

    const owner = await asMember(app, orgId, ['owner']);
    await owner
      .put(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .set('if-match', '"0"')
      .send({
        region: 'eu-central-1',
        apiKey: FakeRecall.GOOD_KEY,
        webhookSecret: SECRET,
      })
      .expect(412);

    await owner
      .delete(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .expect(204);
    expect(secrets.written.has(`orgs/${orgId}/proxenos/recall`)).toBe(false);
    const after = await member
      .get(`/v1/organizations/${orgId}/meeting-providers/recall`)
      .expect(200);
    expect(after.body.connected).toBe(false);
  });

  it("sends a bot once per Synaxis bot, with the organization's key", async () => {
    const notConnected = await sendBot(409);
    expect(notConnected.body.code).toBe('MEETING_PROVIDER_NOT_CONNECTED');
    await connect(200);

    const res = await sendBot(201);
    expect(res.body).toMatchObject({
      botId: BOT,
      meetingId: MEETING,
      provider: 'recall',
      status: 'requested',
    });
    const sent = recall.bots.get(res.body.providerBotId)!;
    expect(sent.idempotencyKey).toBe(BOT);
    expect(sent.body).toMatchObject({
      meeting_url: 'https://meet.google.com/abc-defg-hij',
      bot_name: 'Aether-os notes',
      metadata: { organization_id: orgId, meeting_id: MEETING, bot_id: BOT },
      recording_config: {
        transcript: {},
        audio_mixed_mp3: {},
        participant_events: {},
      },
    });
    // Recall records video unless told not to.
    expect(sent.body.recording_config.video_mixed_mp4).toBeNull();

    expect(sent.body.recording_config).not.toHaveProperty('realtime_endpoints');

    // A live transcript: Recall's low-latency transcription, sent to Synaxis.
    await connectedLive();

    const again = await sendBot(200);
    expect(again.body.providerBotId).toBe(res.body.providerBotId);
    expect(recall.bots.size).toBe(2);

    const refused = await sendBot(
      409,
      '0193a1b2-c3d4-7e5f-8a9b-000000000003',
      'https://zoom.us/j/unjoinable',
    );
    expect(refused.body.code).toBe('MEETING_PROVIDER_REFUSED');

    // Only platform services may.
    const owner = await asMember(app, orgId, ['owner']);
    await owner
      .post(`/v1/organizations/${orgId}/meeting-bots`)
      .send({
        botId: BOT,
        meetingId: MEETING,
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        botName: 'x',
        capabilities: ['transcribe'],
      })
      .expect(403);

    recall.down = true;
    await (
      await synaxis()
    )
      .get(`/v1/organizations/${orgId}/meeting-bots/${BOT}`)
      .expect(503);
  });

  it("turns Recall's verified webhooks into the bot's events, once each", async () => {
    await connect(200);
    const { body: bot } = await sendBot(201);
    const providerBotId = bot.providerBotId as string;

    await webhook('bot.joining_call', providerBotId).expect(202);
    await webhook('bot.in_call_recording', providerBotId, {
      id: 'msg_dup',
    }).expect(202);
    await webhook('bot.in_call_recording', providerBotId, {
      id: 'msg_dup',
    }).expect(202);
    // A late status changes nothing.
    await webhook('bot.joining_call', providerBotId).expect(202);
    // Unsigned, wrongly signed, or for another organization: refused.
    await webhook('bot.call_ended', providerBotId, {
      secret: 'whsec_b3RoZXI=',
    }).expect(401);
    await request(app.getHttpServer())
      .post(`/v1/webhooks/recall/${orgId}`)
      .send({ event: 'bot.done' })
      .expect(401);
    const other = polis.organization();
    await webhook('bot.call_ended', providerBotId, {
      organizationId: other,
    }).expect(401);

    await webhook('bot.call_ended', providerBotId).expect(202);
    recall.report(providerBotId, 'done');
    await webhook('bot.done', providerBotId).expect(202);

    const events = (await outboxEvents(app)).filter((event) =>
      event.eventType.startsWith('meeting-bot.'),
    );
    expect(
      events.map((event) => [
        event.eventType,
        (event.payload as { status?: string }).status ?? null,
        event.aggregateVersion,
      ]),
    ).toEqual([
      ['meeting-bot.status-changed', 'joining', 2],
      ['meeting-bot.status-changed', 'in_call', 3],
      ['meeting-bot.status-changed', 'call_ended', 4],
      ['meeting-bot.status-changed', 'done', 5],
      ['meeting-bot.media-ready', null, 5],
    ]);
    expect(events[0]).toMatchObject({
      organizationId: orgId,
      payload: {
        botId: BOT,
        meetingId: MEETING,
        provider: 'recall',
        providerBotId,
      },
    });

    const client = await synaxis();
    const media = await client
      .get(`/v1/organizations/${orgId}/meeting-bots/${BOT}/media`)
      .expect(200);
    expect(media.body).toMatchObject({
      video: {
        url: `${recall.url}/media/${providerBotId}/video.mp4`,
        format: 'mp4',
      },
      audio: { format: 'mp3' },
      transcript: { format: 'json' },
      participantEvents: { format: 'json' },
    });
    await client
      .post(`/v1/organizations/${orgId}/meeting-bots/${BOT}/leave`)
      .expect(204);
    expect(recall.bots.get(providerBotId)!.left).toBe(true);
    await client
      .delete(`/v1/organizations/${orgId}/meeting-bots/${BOT}/media`)
      .expect(204);
    expect(recall.bots.get(providerBotId)!.mediaDeleted).toBe(true);

    const read = await client
      .get(`/v1/organizations/${orgId}/meeting-bots/${BOT}`)
      .expect(200);
    expect(read.body.status).toBe('done');
    await client
      .get(`/v1/organizations/${other}/meeting-bots/${BOT}`)
      .expect(404);
  });

  it('fails a bot on fatal, with its reason', async () => {
    await connect(200);
    const { body: bot } = await sendBot(201);
    await webhook('bot.fatal', bot.providerBotId).expect(202);
    const [event] = (await outboxEvents(app)).filter(
      (e) => e.eventType === 'meeting-bot.status-changed',
    );
    expect(event.payload).toMatchObject({
      status: 'failed',
      code: 'fatal',
      subCode: 'meeting_not_found',
    });
  });
});
